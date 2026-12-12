import crypto from 'node:crypto'
import os from 'node:os'
import path from 'node:path'
import type {
  AgentStatus,
  AgentStreamEvent,
  ApprovalDecision,
  ApprovalRequest,
  FileChangeRecord,
  WebPreviewRecord
} from '../../shared/types/agent'
import type {
  ContentBlock,
  ImageContentBlock,
  NormalizedMessage
} from '../../shared/types/provider'
import { createGoogleRpcError, normalizeToGoogleRpcError } from '../errors/google-error'
import type { ProviderRegistry } from '../providers/registry'
import { detectThinkingSupport } from '../providers/thinking-detector'
import type { AppStore } from '../storage/store'
import type { ToolRegistry } from '../tools/registry'
import { applyContextCheckpoint, compactConversation, estimateMessageTokens } from './compactor'
import { assembleModelContext, type PromptPrefixMetrics } from './context-assembler'
import type { ContextBuilder } from './context-builder'
import {
  DoomLoopGuard,
  isRetryableTransientError,
  projectMessagesForModel,
  spillOversizedToolOutput
} from './context-window'
import {
  isDangerousApprovalRequest,
  type PermissionAuditLog
} from './permission-audit'
import {
  evaluatePermission,
  extractCommandPrefix,
  resolveWorkspacePath
} from './permission-guard'
import { applyTurnStartTitle, generateAndApplyTurnTitle } from './title-generator'
import { TurnLoopTracker, type TurnTelemetryStore } from './turn-telemetry'

const READ_ONLY_PARALLEL_TOOLS = new Set([
  'read_file',
  'read_document',
  'list_dir',
  'search_files',
  'grep_files',
  'web_search',
  'web_fetch',
  'memory_list',
  'update_task_plan',
  'rename_session'
])

function sleepWithAbort(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error('Aborted'))
      return
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = (): void => {
      clearTimeout(timer)
      reject(new Error('Aborted'))
    }
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

interface PendingApproval {
  request: ApprovalRequest
  resolve: (res: { decision: ApprovalDecision; customPrefix?: string }) => void
}

export class AgentLoop {
  private activeControllers = new Map<string, AbortController>()
  private pendingApprovals = new Map<string, PendingApproval>()
  private renamedByToolSessions = new Set<string>()
  private lastCanonicalPrefixBySession = new Map<string, string>()
  private lastPrefixMetricsBySession = new Map<string, PromptPrefixMetrics>()

  getLastPrefixMetrics(sessionId: string): PromptPrefixMetrics | undefined {
    return this.lastPrefixMetricsBySession.get(sessionId)
  }

  /** Releases all in-memory prefix caches and persisted telemetry/audit artifacts for a deleted session. */
  purgeSessionState(sessionId: string): void {
    this.lastCanonicalPrefixBySession.delete(sessionId)
    this.lastPrefixMetricsBySession.delete(sessionId)
    this.renamedByToolSessions.delete(sessionId)
    this.auditLog?.purgeSession(sessionId)
    this.telemetryStore?.purgeSession(sessionId)
  }
  private delegatedCommands=new Map<string,Promise<unknown>>()

  async executeDelegatedCommand(command:string,ctx:import('../../shared/types/tool').ToolExecutionContext) {
    const previous=this.delegatedCommands.get(ctx.sessionId)??Promise.resolve()
    const next=previous.catch(()=>{}).then(async()=>{
      ctx.signal.throwIfAborted()
      const session=this.store.getSession(ctx.sessionId);if(!session)throw new Error('会话已删除')
      const permission=evaluatePermission({mode:session.permissionMode,toolName:'run_command',riskLevel:'exec',isInsideWorkspace:true,hasWorkspaceRoot:!!ctx.workspaceRoot,command,whitelist:this.store.getSettings().commandWhitelist})
      if(permission==='deny')throw new Error('权限守卫拒绝子助手命令')
      if(permission==='ask') {
        const request:ApprovalRequest={id:'child_'+crypto.randomUUID(),sessionId:ctx.sessionId,turnId:ctx.turnId,toolCallId:ctx.toolCallId,toolName:'candidate_verify',riskLevel:'exec',title:'子助手请求运行候选验证',detail:command,command,commandPrefix:extractCommandPrefix(command),cwd:ctx.workspaceRoot??undefined}
        const onAbort=()=>this.resolveApproval(request.id,'reject');ctx.signal.addEventListener('abort',onAbort,{once:true})
        try {const {decision}=await this.requestApproval(request);if(decision==='reject')throw new Error('用户拒绝子助手命令')}
        finally{ctx.signal.removeEventListener('abort',onAbort);this.setStatus(ctx.sessionId,this.activeControllers.has(ctx.sessionId)?'executing_tools':'idle')}
      }
      ctx.signal.throwIfAborted()
      return this.toolRegistry.get('run_command')!.execute({command,cwd:ctx.workspaceRoot,background:false,timeout_ms:120000},ctx)
    })
    this.delegatedCommands.set(ctx.sessionId,next)
    try{return await next}finally{if(this.delegatedCommands.get(ctx.sessionId)===next)this.delegatedCommands.delete(ctx.sessionId)}
  }

  constructor(
    private store: AppStore,
    private providerRegistry: ProviderRegistry,
    private toolRegistry: ToolRegistry,
    private contextBuilder: ContextBuilder,
    private emitEvent: (event: AgentStreamEvent) => void,
    private auditLog?: PermissionAuditLog,
    private telemetryStore?: TurnTelemetryStore
  ) {}

  markRenamedInTurn(sessionId: string): void {
    this.renamedByToolSessions.add(sessionId)
  }

  private setStatus(sessionId: string, status: AgentStatus): void {
    this.store.setSessionStatus(sessionId, status)
    this.emitEvent({ type: 'status_change', sessionId, status })
  }

  abortSession(sessionId: string): void {
    const controller = this.activeControllers.get(sessionId)
    if (controller) {
      controller.abort()
      this.setStatus(sessionId, 'aborted')
    }
    for (const [id, pending] of this.pendingApprovals.entries()) {
      if (pending.request.sessionId === sessionId) {
        this.auditLog?.record({
          at: Date.now(),
          sessionId: pending.request.sessionId,
          toolName: pending.request.toolName,
          riskLevel: pending.request.riskLevel,
          summary: pending.request.command || pending.request.detail || pending.request.title,
          decision: 'reject',
          source: 'abort'
        })
        pending.resolve({ decision: 'reject' })
        this.pendingApprovals.delete(id)
      }
    }
  }

  resolveApproval(
    approvalId: string,
    decision: ApprovalDecision,
    customPrefix?: string
  ): boolean {
    const pending = this.pendingApprovals.get(approvalId)
    if (!pending) return false
    this.pendingApprovals.delete(approvalId)
    this.auditLog?.record({
      at: Date.now(),
      sessionId: pending.request.sessionId,
      toolName: pending.request.toolName,
      riskLevel: pending.request.riskLevel,
      summary: pending.request.command || pending.request.detail || pending.request.title,
      decision: customPrefix ? `${decision}:${customPrefix}` : decision,
      source: 'user'
    })
    pending.resolve({ decision, customPrefix })
    return true
  }

  private async requestApproval(
    request: ApprovalRequest
  ): Promise<{ decision: ApprovalDecision; customPrefix?: string }> {
    const reqSummary = request.command || request.detail || request.title
    const dangerous = isDangerousApprovalRequest(request.toolName, reqSummary)
    return await new Promise((resolve) => {
      let timer: ReturnType<typeof setTimeout> | null = null
      const finish = (res: { decision: ApprovalDecision; customPrefix?: string }): void => {
        if (timer) clearTimeout(timer)
        resolve(res)
      }
      if (dangerous) {
        // Dangerous operations auto-reject after 5 minutes; normal write/exec stays suspended awaiting user return
        timer = setTimeout(() => {
          if (this.pendingApprovals.delete(request.id)) {
            this.auditLog?.record({
              at: Date.now(),
              sessionId: request.sessionId,
              toolName: request.toolName,
              riskLevel: request.riskLevel,
              summary: reqSummary,
              decision: 'reject',
              source: 'timeout'
            })
            this.emitEvent({
              type: 'notice',
              sessionId: request.sessionId,
              message: `高危操作审批超时（5 分钟），已自动拒绝：${request.toolName}`
            })
            finish({ decision: 'reject' })
          }
        }, 5 * 60 * 1000)
        timer.unref?.()
      }
      this.pendingApprovals.set(request.id, { request, resolve: finish })
      this.setStatus(request.sessionId, 'awaiting_approval')
      this.emitEvent({ type: 'approval_required', request })
    })
  }

  async retryTurn(sessionId: string, assistantMessageId: string, turnId?: string): Promise<string> {
    if (assistantMessageId) {
      const ok = this.store.truncateFromMessage(sessionId, assistantMessageId)
      if (!ok) throw new Error('未找到目标消息，无法重试')
    }
    return this.runTurn({
      sessionId,
      turnId,
      userText: '',
      skipAppendUserMessage: true
    })
  }

  async runTurn(params: {
    turnId?: string
    sessionId: string
    userText: string
    attachments?: { files: string[]; images: ImageContentBlock[]; skills?: string[] }
    skipAppendUserMessage?: boolean
  }): Promise<string> {
    const session = this.store.getSession(params.sessionId)
    if (!session) throw new Error(`未找到会话: ${params.sessionId}`)

    const workspace = this.store.getWorkspace(session.workspaceId)
    const workspaceRoot = workspace?.rootPath ?? null

    // Abort any previous in-flight run on this session
    this.abortSession(params.sessionId)

    const turnId = params.turnId ?? `turn_${crypto.randomUUID().slice(0, 10)}`
    if(!this.store.hasRun(params.sessionId,turnId))this.store.recordRun(params.sessionId,turnId,'running')
    const controller = new AbortController()
    this.activeControllers.set(params.sessionId, controller)

    // Lock session engine permanently once conversation begins
    this.store.lockSessionEngine(params.sessionId)
    this.renamedByToolSessions.delete(params.sessionId)

    // Default behavior: immediately update session title at the start of each turn
    const turnStartRename = !params.skipAppendUserMessage && params.userText.trim()
      ? applyTurnStartTitle({
          sessionId: params.sessionId,
          userText: params.userText,
          store: this.store,
          emitEvent: this.emitEvent
        })
      : null

    if (!params.skipAppendUserMessage) {
      // Persist user message with expanded @file mentions, clean skill labels & images
      const userBlocks: ContentBlock[] = []
      const skillNames = this.contextBuilder.expandSkillAttachments(
        workspaceRoot,
        params.attachments?.skills
      ).names
      const skillHeader =
        skillNames.length > 0 ? `[使用技能: ${skillNames.join('、')}]\n\n` : ''
      const mentionContext = this.contextBuilder.expandFileMentions(
        workspaceRoot,
        params.attachments?.files ?? []
      )
      const fullUserText = [skillHeader.trim(), mentionContext, params.userText]
        .filter(Boolean)
        .join('\n\n')

      if (fullUserText.trim()) {
        userBlocks.push({ type: 'text', text: fullUserText })
      }
      for (const img of params.attachments?.images ?? []) {
        userBlocks.push(img)
      }

      const userMsg: NormalizedMessage = {
        id: crypto.randomUUID(),
        sessionId: params.sessionId,
        turnId,
        role: 'user',
        blocks: userBlocks,
        createdAt: Date.now()
      }
      this.store.appendMessage(userMsg)
    }

    const loopSettings = this.store.getSettings().agentLoop
    const maxSteps = Math.max(10, Math.min(60, loopSettings?.maxSteps ?? 35))
    const autoCompactEnabled = loopSettings?.autoCompactEnabled ?? true
    const autoCompactThreshold = Math.max(0.5, Math.min(0.92, loopSettings?.autoCompactThreshold ?? 0.78))
    const doomGuard = new DoomLoopGuard()
    const loopTracker = new TurnLoopTracker()
    const turnStartedAt = Date.now()
    let loopNotified = false
    const limitedToolCalls = new Map<string, number>()
    let stepLimitReached = false
    let autoCompactedThisTurn = false

    try {
      const tools = this.toolRegistry.listDefinitions()

      for (let step = 0; step < maxSteps; step++) {
        if (controller.signal.aborted) break

        // Re-read session so mid-session model switching & taskPlan updates take effect immediately
        const latestSession = this.store.getSession(params.sessionId)!
        if (!latestSession.modelId?.trim()) {
          throw createGoogleRpcError(
            'INVALID_ARGUMENT',
            '尚未选择第三方 API 模型。请先在「设置 → 模型与厂商 API」中拉取或添加模型后再发起对话。',
            'third-party-api',
            { details: { providerId: latestSession.providerId } }
          )
        }
        const { adapter, config: providerConfig } = this.providerRegistry.getAdapter(
          latestSession.providerId
        )
        const autoDetect = detectThinkingSupport(providerConfig.protocol, latestSession.modelId)
        const modelConfig = providerConfig.models.find(
          (m) => m.id === latestSession.modelId
        ) ?? {
          id: latestSession.modelId,
          name: latestSession.modelId,
          contextWindow: 128000,
          capabilities: {
            vision: true,
            thinking: autoDetect.thinking,
            thinkingProfile: autoDetect.thinkingProfile,
            thinkingAutoDetected: true,
            thinkingOverride: 'auto' as const,
            tools: true,
            promptCache: false
          },
          enabled: true
        }

        // Cache-disciplined context assembly: static prefix + frozen history + ephemeral dynamic tail
        const checkpoint = this.store.getContextCheckpoint(params.sessionId)
        const staticSystemPrompt = this.contextBuilder.buildStaticSystemPrompt(workspaceRoot, {
          workspaceId: session.workspaceId,
          agentPresetId: latestSession.agentPresetId
        })
        const ruleSources = [...(this.contextBuilder.lastRuleSources ?? [])]
        const dynamicTailSections = this.contextBuilder.buildDynamicTailSections(workspaceRoot, {
          workspaceId: session.workspaceId,
          invokedSkillIds: params.attachments?.skills,
          taskPlan: latestSession.taskPlan
        })
        const wfCtx = (await this.contextBuilder.workflowContext?.(params.sessionId)) ?? ''
        if (wfCtx.trim()) dynamicTailSections.push(wfCtx.trim())
        const workflowExhausted = (await this.contextBuilder.workflowExhausted?.(params.sessionId)) ?? false
        if (workflowExhausted) {
          dynamicTailSections.push(
            '自动修复已达到两轮上限。本轮只能总结证据与阻塞，不可再调用工具；等待用户决定。'
          )
        }

        let assembled = assembleModelContext({
          sessionId: params.sessionId,
          staticSystemPrompt,
          dynamicTailSections,
          messages: latestSession.messages,
          checkpoint,
          tools,
          previousCanonicalPrefix: this.lastCanonicalPrefixBySession.get(params.sessionId)
        })
        let systemPrompt = assembled.systemPrompt
        let projectedMessages = assembled.messages
        let effectiveTools = assembled.tools
        const projectedTokens = estimateMessageTokens(projectedMessages)
        const ctxWindow = Math.max(8000, modelConfig.contextWindow || 128000)
        const promptTokens = Math.ceil(systemPrompt.length / 3.5)

        if (
          autoCompactEnabled &&
          !autoCompactedThisTurn &&
          latestSession.messages.length >= 8 &&
          projectedTokens + promptTokens >= ctxWindow * autoCompactThreshold
        ) {
          autoCompactedThisTurn = true
          try {
            const compacted = await compactConversation({
              sessionId: params.sessionId,
              messages: latestSession.messages,
              adapter,
              modelId: modelConfig.id,
              previousCheckpoint: checkpoint,
              signal: controller.signal,
              recentTokenBudget: Math.max(1000, Math.floor(ctxWindow * 0.58) - promptTokens),
              taskPlan: latestSession.taskPlan,
              modifiedFiles: latestSession.changes
                .filter((c) => !c.undone)
                .map((c) => c.relativePath)
            })
            if (compacted.checkpoint && this.store.saveContextCheckpoint(params.sessionId, compacted.checkpoint)) {
              this.store.updateSession(params.sessionId, {
                estimatedTokens: compacted.afterTokens
              })
              assembled = assembleModelContext({
                sessionId: params.sessionId,
                staticSystemPrompt,
                dynamicTailSections,
                messages: latestSession.messages,
                checkpoint: compacted.checkpoint,
                tools,
                previousCanonicalPrefix: this.lastCanonicalPrefixBySession.get(params.sessionId)
              })
              systemPrompt = assembled.systemPrompt
              projectedMessages = assembled.messages
              effectiveTools = assembled.tools
              const savedPct = Math.max(
                1,
                Math.round(((compacted.beforeTokens - compacted.afterTokens) / Math.max(1, compacted.beforeTokens)) * 100)
              )
              this.emitEvent({
                type: 'notice',
                sessionId: params.sessionId,
                message: `已自动精简历史上下文（节省约 ${savedPct}% 空间），任务继续执行`
              })
            }
          } catch {
            // Never fail a running turn if auto-compaction fails
          }
        }
        this.lastCanonicalPrefixBySession.set(params.sessionId, assembled.canonicalPrefix)
        this.lastPrefixMetricsBySession.set(params.sessionId, assembled.metrics)
        if (controller.signal.aborted) break

        this.setStatus(params.sessionId, 'streaming')

        let thinkingText = ''
        let thinkingSignature: string | undefined
        let assistantText = ''
        const toolCalls: Array<{ id: string; name: string; input: Record<string, unknown> }> = []
        let inputTokens = 0
        let outputTokens = 0

        const maxRetries = 3
        for (let attempt = 0; attempt <= maxRetries; attempt++) {
          thinkingText = ''
          thinkingSignature = undefined
          assistantText = ''
          toolCalls.length = 0
          inputTokens = 0
          outputTokens = 0
          try {
            this.store.recordContextRequest(params.sessionId, projectedMessages.length, promptTokens, this.store.getContextCheckpoint(params.sessionId)?.coveredMessages ?? 0, projectedMessages, ruleSources)
            await adapter.streamChat(
              {
                model: modelConfig.id,
                systemPrompt,
                messages: projectedMessages,
                tools: workflowExhausted ? [] : effectiveTools,
                capabilities: modelConfig.capabilities,
                thinkingLevel: latestSession.thinkingLevel
              },
              (chunk) => {
                if (chunk.type === 'thinking_delta') {
                  if (chunk.delta) {
                    thinkingText += chunk.delta
                    this.emitEvent({
                      type: 'thinking_delta',
                      sessionId: params.sessionId,
                      turnId,
                      delta: chunk.delta
                    })
                  }
                  if (chunk.signature) {
                    thinkingSignature = (thinkingSignature ?? '') + chunk.signature
                  }
                } else if (chunk.type === 'text_delta') {
                  assistantText += chunk.delta
                  this.emitEvent({
                    type: 'text_delta',
                    sessionId: params.sessionId,
                    turnId,
                    delta: chunk.delta
                  })
                } else if (chunk.type === 'tool_call') {
                  toolCalls.push({ id: chunk.id, name: chunk.name, input: chunk.input })
                  this.emitEvent({
                    type: 'tool_call_start',
                    sessionId: params.sessionId,
                    turnId,
                    toolCallId: chunk.id,
                    name: chunk.name,
                    input: chunk.input
                  })
                } else if (chunk.type === 'usage') {
                  inputTokens = chunk.usage.inputTokens
                  outputTokens = chunk.usage.outputTokens
                }
              },
              controller.signal
            )
            break
          } catch (streamErr) {
            const canRetry =
              attempt < maxRetries &&
              !controller.signal.aborted &&
              !assistantText &&
              !thinkingText &&
              toolCalls.length === 0 &&
              isRetryableTransientError(streamErr)
            if (!canRetry) throw streamErr
            const delayMs = 1500 * Math.pow(2, attempt)
            this.emitEvent({
              type: 'notice',
              sessionId: params.sessionId,
              message: `接口暂时繁忙，${Math.round(delayMs / 1000)} 秒后自动重连（第 ${attempt + 1}/${maxRetries} 次）…`
            })
            await sleepWithAbort(delayMs, controller.signal)
          }
        }

        const assistantBlocks: ContentBlock[] = []
        if (thinkingText) {
          // Runtime thinking auto-discovery: if a model produced thinking chunks, persist its detected capability
          if (!modelConfig.capabilities.thinking && modelConfig.capabilities.thinkingOverride !== 'force_off') {
            const targetModel = providerConfig.models.find((m) => m.id === modelConfig.id)
            if (targetModel) {
              targetModel.capabilities.thinking = true
              targetModel.capabilities.thinkingAutoDetected = true
              this.store.saveProvider(providerConfig)
            }
          }
          assistantBlocks.push({
            type: 'thinking',
            thinking: thinkingText,
            signature: thinkingSignature,
            originProviderId: providerConfig.id,
            originProtocol: providerConfig.protocol
          })
        }
        if (assistantText) {
          assistantBlocks.push({ type: 'text', text: assistantText })
        }
        if(workflowExhausted){
          stepLimitReached=true
          for(const tc of toolCalls)this.emitEvent({type:'tool_call_end',sessionId:params.sessionId,turnId,toolCallId:tc.id,name:tc.name,output:'自动修复预算已耗尽，未执行',isError:true,durationMs:0})
          toolCalls.length=0
          if(!assistantText)assistantBlocks.push({type:'text',text:'自动修复已达到两轮上限，请在执行与开发面板核对证据并决定是否继续。'})
        }
        for (const tc of toolCalls) {
          assistantBlocks.push({
            type: 'tool_call',
            id: tc.id,
            name: tc.name,
            input: tc.input
          })
        }

        if (assistantBlocks.length > 0) {
          this.store.appendMessage({
            id: crypto.randomUUID(),
            sessionId: params.sessionId,
            turnId,
            role: 'assistant',
            blocks: assistantBlocks,
            providerId: providerConfig.id,
            modelId: modelConfig.id,
            usage: { inputTokens, outputTokens },
            createdAt: Date.now()
          })
        }

        const updatedMsgs = this.store.getSession(params.sessionId)?.messages ?? []
        const estimatedTotal = estimateMessageTokens(projectMessagesForModel(
          applyContextCheckpoint(updatedMsgs, this.store.getContextCheckpoint(params.sessionId))
        ))
        this.store.updateSession(params.sessionId, { estimatedTokens: estimatedTotal })
        if (assistantBlocks.length > 0) {
          const hasRealUsage = inputTokens > 0 || outputTokens > 0
          const estOut = Math.max(
            1,
            Math.ceil((thinkingText.length + assistantText.length) / 3)
          )
          const estIn = Math.max(1, estimatedTotal - estOut)
          this.store.recordUsage({
            sessionId: params.sessionId,
            sessionTitle: latestSession.title,
            engineType: 'third-party-api',
            providerId: providerConfig.id,
            modelId: modelConfig.id,
            inputTokens: hasRealUsage ? inputTokens : estIn,
            outputTokens: hasRealUsage ? outputTokens : estOut,
            estimated: !hasRealUsage
          })
        }
        this.emitEvent({
          type: 'usage_update',
          sessionId: params.sessionId,
          turnId,
          inputTokens,
          outputTokens,
          estimatedTotalTokens: estimatedTotal
        })

        if (toolCalls.length === 0) {
          break
        }

        if (controller.signal.aborted || step === maxSteps - 1) {
          const isStepCap = !controller.signal.aborted && step === maxSteps - 1
          if (isStepCap) {
            stepLimitReached = true
          }
          const syntheticResults: ContentBlock[] = toolCalls.map((tc) => ({
            type: 'tool_result',
            toolCallId: tc.id,
            name: tc.name,
            output: isStepCap
              ? '已达到本轮最大工具调用步数上限，暂未执行该工具，可点击「继续执行」续跑。'
              : '用户已中止本轮执行，该工具未执行。',
            isError: true
          }))
          this.store.appendMessage({
            id: crypto.randomUUID(),
            sessionId: params.sessionId,
            turnId,
            role: 'user',
            blocks: syntheticResults,
            createdAt: Date.now()
          })
          break
        }

        // Execute requested tools (parallel for pure read-only batches, sequential for mutations)
        this.setStatus(params.sessionId, 'executing_tools')
        const currentSettings = this.store.getSettings()
        const currentSession = this.store.getSession(params.sessionId)!

        const canRunParallel =
          toolCalls.length > 1 &&
          toolCalls.every((tc) => {
            if (!READ_ONLY_PARALLEL_TOOLS.has(tc.name)) return false
            const tool = this.toolRegistry.get(tc.name)
            if (!tool) return false
            const targetPath = typeof tc.input.path === 'string' ? tc.input.path : undefined
            const isInsideWorkspace = targetPath
              ? resolveWorkspacePath(targetPath, workspaceRoot).isInsideWorkspace
              : true
            return (
              evaluatePermission({
                mode: currentSession.permissionMode,
                toolName: tc.name,
                riskLevel: tool.definition.riskLevel,
                isInsideWorkspace,
                hasWorkspaceRoot: Boolean(workspaceRoot),
                whitelist: currentSettings.commandWhitelist
              }) === 'allow'
            )
          })

        const executeSingleTool = async (tc: {
          id: string
          name: string
          input: Record<string, unknown>
        }): Promise<ContentBlock> => {
          const tool = this.toolRegistry.get(tc.name)
          if (!tool) {
            const msg = `未知工具: ${tc.name}`
            this.emitEvent({
              type: 'tool_call_end',
              sessionId: params.sessionId,
              turnId,
              toolCallId: tc.id,
              name: tc.name,
              output: msg,
              isError: true,
              durationMs: 0
            })
            return {
              type: 'tool_result',
              toolCallId: tc.id,
              name: tc.name,
              output: msg,
              isError: true
            }
          }

          const latestSettings = this.store.getSettings()
          const latestSess = this.store.getSession(params.sessionId)!
          const targetPath = typeof tc.input.path === 'string' ? tc.input.path : undefined
          const command = typeof tc.input.command === 'string' ? tc.input.command : undefined

          let isInsideWorkspace = true
          let resolvedPath: string | undefined
          if (targetPath) {
            const res = resolveWorkspacePath(targetPath, workspaceRoot)
            isInsideWorkspace = res.isInsideWorkspace
            resolvedPath = res.resolvedPath
          }

          const perm = evaluatePermission({
            mode: latestSess.permissionMode,
            toolName: tc.name,
            riskLevel: tool.definition.riskLevel,
            isInsideWorkspace,
            hasWorkspaceRoot: Boolean(workspaceRoot),
            command,
            whitelist: latestSettings.commandWhitelist
          })

          if (perm === 'deny') {
            const denyMsg = '权限守卫已拦截：检测到高危破坏性命令，禁止执行。'
            this.emitEvent({
              type: 'tool_call_end',
              sessionId: params.sessionId,
              turnId,
              toolCallId: tc.id,
              name: tc.name,
              output: denyMsg,
              isError: true,
              durationMs: 0
            })
            return {
              type: 'tool_result',
              toolCallId: tc.id,
              name: tc.name,
              output: denyMsg,
              isError: true
            }
          }

          if (perm === 'ask' || (tool.confirmInAskMode && latestSess.permissionMode === 'ask')) {
            const commandPrefix = command ? extractCommandPrefix(command) : undefined
            const approvalReq: ApprovalRequest = {
              id: `appr_${crypto.randomUUID().slice(0, 8)}`,
              sessionId: params.sessionId,
              turnId,
              toolCallId: tc.id,
              toolName: tc.name,
              riskLevel: tool.definition.riskLevel,
              title: tool.confirmInAskMode ?? (command
                ? '等待批准 · 执行本地命令'
                : !isInsideWorkspace && resolvedPath
                  ? '等待批准 · 越界本地路径访问'
                  : `等待批准 · ${tc.name}`),
              detail: command || resolvedPath || JSON.stringify(tc.input),
              command,
              commandPrefix,
              filePath: resolvedPath,
              isOutsideWorkspace: !isInsideWorkspace,
              cwd: typeof tc.input.cwd === 'string' ? tc.input.cwd : workspaceRoot ?? process.cwd()
            }

            const { decision, customPrefix } = await this.requestApproval(approvalReq)
            if (decision === 'reject') {
              const rejMsg = '用户拒绝执行该操作。请调整方案或向用户确认替代做法。'
              this.emitEvent({
                type: 'tool_call_end',
                sessionId: params.sessionId,
                turnId,
                toolCallId: tc.id,
                name: tc.name,
                output: rejMsg,
                isError: true,
                durationMs: 0
              })
              return {
                type: 'tool_result',
                toolCallId: tc.id,
                name: tc.name,
                output: rejMsg,
                isError: true
              }
            }

            if (decision === 'allow_prefix') {
              const prefixToSave = customPrefix || commandPrefix
              if (prefixToSave) {
                this.store.addWhitelistPrefix(prefixToSave)
              }
            }
            this.setStatus(params.sessionId, 'executing_tools')
          }

          const started = Date.now()
          try {
            if (tool.maxCallsPerTurn !== undefined) {
              const calls = limitedToolCalls.get(tc.name) ?? 0
              if (calls >= tool.maxCallsPerTurn) throw new Error('本轮已达到该审阅工具的调用上限，请汇总现有结论')
              limitedToolCalls.set(tc.name, calls + 1)
            }
            const execResult = await tool.execute(tc.input, {
              sessionId: params.sessionId,
              turnId,
              toolCallId: tc.id,
              workspaceRoot,
              signal: controller.signal,
              emitOutput: (chunk) => {
                this.emitEvent({
                  type: 'tool_output_delta',
                  sessionId: params.sessionId,
                  turnId,
                  toolCallId: tc.id,
                  chunk
                })
              },
              emitWebPreview: (preview: WebPreviewRecord) => {
                this.emitEvent({
                  type: 'web_preview',
                  sessionId: params.sessionId,
                  preview
                })
              }
            })

            const durationMs = Date.now() - started
            this.emitEvent({
              type: 'tool_call_end',
              sessionId: params.sessionId,
              turnId,
              toolCallId: tc.id,
              name: tc.name,
              output: execResult.output,
              isError: execResult.isError,
              durationMs,
              metadata: execResult.metadata
            })

            if (execResult.metadata?.change) {
              void (execResult.metadata.change as FileChangeRecord)
            }

            const guardHint = doomGuard.record(tc.name, tc.input, Boolean(execResult.isError))
            const loopCheck = loopTracker.record(tc.name, tc.input, Boolean(execResult.isError))
            if (loopCheck.suspectedLoop && !loopNotified) {
              loopNotified = true
              this.emitEvent({
                type: 'notice',
                sessionId: params.sessionId,
                message: `检测到疑似循环（${loopCheck.reason}），可随时停止并调整指令`
              })
            }
            const archiveDir = path.join(os.tmpdir(), 'ethans-agent-tool-outputs', params.sessionId)
            const safeOutput = spillOversizedToolOutput(execResult.output, archiveDir, tc.id)
            const finalOutput = guardHint ? `${safeOutput}\n\n${guardHint}` : safeOutput

            return {
              type: 'tool_result',
              toolCallId: tc.id,
              name: tc.name,
              output: finalOutput,
              isError: execResult.isError
            }
          } catch (err) {
            const errMsg = err instanceof Error ? err.message : String(err)
            const guardHint = doomGuard.record(tc.name, tc.input, true)
            const fullErr = guardHint
              ? `工具执行异常: ${errMsg}\n\n${guardHint}`
              : `工具执行异常: ${errMsg}`
            this.emitEvent({
              type: 'tool_call_end',
              sessionId: params.sessionId,
              turnId,
              toolCallId: tc.id,
              name: tc.name,
              output: `工具执行异常: ${errMsg}`,
              isError: true,
              durationMs: Date.now() - started
            })
            return {
              type: 'tool_result',
              toolCallId: tc.id,
              name: tc.name,
              output: fullErr,
              isError: true
            }
          }
        }

        const toolResults: ContentBlock[] = canRunParallel
          ? await Promise.all(toolCalls.map((tc) => executeSingleTool(tc)))
          : await (async () => {
              const out: ContentBlock[] = []
              for (const tc of toolCalls) {
                if (controller.signal.aborted) {
                  // Always emit paired tool_result so Anthropic/OpenAI history never becomes corrupt
                  out.push({
                    type: 'tool_result',
                    toolCallId: tc.id,
                    name: tc.name,
                    output: '用户已取消执行此工具。',
                    isError: true
                  })
                  continue
                }
                out.push(await executeSingleTool(tc))
              }
              return out
            })()

        if (toolResults.length > 0) {
          if (step === maxSteps - 2) {
            toolResults.push({
              type: 'text',
              text: '[系统提示] 当前轮次即将达到最大步数上限，请尽快汇总已完成进展与剩余事项，方便用户一键继续执行。'
            })
          }
          this.store.appendMessage({
            id: crypto.randomUUID(),
            sessionId: params.sessionId,
            turnId,
            role: 'user',
            blocks: toolResults,
            createdAt: Date.now()
          })
        }
      }

      const aborted = controller.signal.aborted
      const latestMetrics = this.lastPrefixMetricsBySession.get(params.sessionId)
      if (this.telemetryStore && latestMetrics) {
        this.telemetryStore.record({
          turnId,
          sessionId: params.sessionId,
          at: Date.now(),
          durationMs: Math.max(0, Date.now() - turnStartedAt),
          compacted: autoCompactedThisTurn,
          prefix: latestMetrics,
          toolCallCount: loopTracker.totalCalls,
          toolFailureCount: loopTracker.totalFailures,
          maxConsecutiveFailures: loopTracker.maxConsecutiveFailures,
          repeatedSameCallCount: loopTracker.maxSameCallRepeats,
          suspectedLoop: loopNotified
        })
      }
      this.setStatus(params.sessionId, aborted ? 'aborted' : 'idle')
      this.emitEvent({
        type: 'turn_complete',
        sessionId: params.sessionId,
        turnId,
        aborted,
        stepLimitReached
      })
      if (!aborted && !turnStartRename?.explicit && !this.renamedByToolSessions.has(params.sessionId)) {
        const latestSess = this.store.getSession(params.sessionId)
        const lastAssistant = [...(latestSess?.messages ?? [])]
          .reverse()
          .find((m) => m.role === 'assistant' && m.turnId === turnId)
        const assistantReply =
          lastAssistant?.blocks
            .filter((b) => b.type === 'text')
            .map((b) => (b.type === 'text' ? b.text : ''))
            .join('\n') ?? ''
        const lastUser = [...(latestSess?.messages ?? [])]
          .reverse()
          .find((m) => m.role === 'user' && m.blocks.some((b) => b.type === 'text'))
        const userPromptText =
          params.userText.trim() ||
          (lastUser?.blocks
            .filter((b) => b.type === 'text')
            .map((b) => (b.type === 'text' ? b.text : ''))
            .join('\n') ?? '')
        void generateAndApplyTurnTitle({
          sessionId: params.sessionId,
          userText: userPromptText,
          assistantText: assistantReply,
          store: this.store,
          emitEvent: this.emitEvent,
          providerRegistry: this.providerRegistry
        })
      }
      return turnId
    } catch (err) {
      const gErr = normalizeToGoogleRpcError(err, 'third-party-api')
      const aborted = controller.signal.aborted || gErr.status === 'CANCELLED'
      this.setStatus(params.sessionId, aborted ? 'aborted' : 'error')
      if (!aborted) {
        this.emitEvent({
          type: 'error',
          sessionId: params.sessionId,
          turnId,
          message: gErr.message,
          googleError: gErr
        })
      }
      this.emitEvent({ type: 'turn_complete', sessionId: params.sessionId, turnId, aborted })
      return turnId
    } finally {
      if (this.activeControllers.get(params.sessionId) === controller) {
        this.activeControllers.delete(params.sessionId)
      }
    }
  }
}
