import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import crypto from 'node:crypto'
import type {
  AcpConfigOption,
  AcpConnectionState,
  AcpEngineType,
  AcpRuntimeConfig,
  AcpSlashCommand
} from '../../shared/types/acp'
import type {
  AgentStatus,
  AgentStreamEvent,
  ApprovalDecision,
  ApprovalRequest
} from '../../shared/types/agent'
import type { GoogleRpcError } from '../../shared/types/errors'
import type {
  ContentBlock,
  ImageContentBlock,
  NormalizedMessage
} from '../../shared/types/provider'
import { extractCompactionFacts } from '../agent/compactor'
import type { ContextBuilder } from '../agent/context-builder'
import { captureWorkspaceBaseline, type SnapshotManager } from '../agent/snapshot-manager'
import {
  applyTurnStartTitle,
  generateAndApplyTurnTitle,
  sanitizeGeneratedTitle
} from '../agent/title-generator'
import { createGoogleRpcError, normalizeToGoogleRpcError } from '../errors/google-error'
import { injectSystemProxyEnv } from '../network/system-proxy'
import type { ProviderRegistry } from '../providers/registry'
import type { AppStore } from '../storage/store'
import {
  discoverAntigravityInstallations,
  discoverCodexAcpInstallations,
  getOfficialAgyInstallCommand,
  getOfficialCodexAcpInstallCommand,
  resolveAcpSpawnSpec
} from './discovery'
import {
  buildAcpContinuityHint,
  buildAcpHistoryRecoveryPrompt,
  buildAcpMcpServers,
  parseAcpAvailableCommands,
  parseAcpConfigOptions
} from './protocol-helpers'

export {
  buildAcpHistoryRecoveryPrompt,
  buildAcpMcpServers,
  parseAcpAvailableCommands,
  parseAcpConfigOptions
}

export const CODEX_NATURAL_STYLE_DIRECTIVE = [
  '<communication_style>',
  '请以自然、直接、像资深同事结对协作的语气沟通，保持事实准确与安全边界清晰，同时遵守以下表达规范：',
  '1. 直接给结论和可执行方案，不要铺垫“作为 AI 助手”“以下仅供参考”“请务必注意风险”等套话与免责声明。',
  '2. 不必为了显得严谨而把简单问题拆成冗长的八股文模板；能三句话说清的就三句话说清。',
  '3. 遇到真实限制或未验证项时，用一句具体、平实的话说明边界即可（例如“我只验证了单测，还没在真机上跑过”），不要反复强调或推诿。',
  '4. 避免机械复述用户刚说过的话，也不要在每次回复结尾强行加“如果你还需要我做……请随时告诉我”。',
  '</communication_style>'
].join('\n')

interface JsonRpcRequest {
  jsonrpc: '2.0'
  id: number | string
  method: string
  params?: unknown
}

interface JsonRpcResponse {
  jsonrpc: '2.0'
  id: number | string
  result?: unknown
  error?: { code: number; message: string; data?: unknown }
}

interface PendingRpc {
  resolve: (val: unknown) => void
  reject: (err: unknown) => void
  method: string
  acpSessionId?: string
  inactivityBased?: boolean
  resetTimer: () => void
  pauseTimer: () => void
  clearTimer: () => void
}

interface ActiveTurnBuffer {
  localSessionId: string
  acpSessionId: string
  turnId: string
  thinkingText: string
  assistantText: string
  orderedBlocks: ContentBlock[]
  tools: Map<
    string,
    { id: string; name: string; input: Record<string, unknown>; output: string; startedAt: number; isError?: boolean }
  >
}

interface PendingAcpApproval {
  request: ApprovalRequest
  rpcId: number | string
  options: Array<{ optionId: string; kind?: string; name?: string }>
}

interface EnsuredAcpSession {
  acpSessionId: string
  isNewAcpSession: boolean
  restored: boolean
}

export class AntigravityAcpManager {
  private proc: ChildProcessWithoutNullStreams | null = null
  private connectPromise: Promise<AcpConnectionState> | null = null
  private ensureSessionPromises = new Map<string, Promise<EnsuredAcpSession>>()
  private stdoutBuf = ''
  private stderrLines: string[] = []
  private nextRpcId = 1
  private pendingRpcs = new Map<number, PendingRpc>()
  private acpSessionByLocal = new Map<string, string>()
  private commandsByRemoteSession = new Map<string, AcpSlashCommand[]>()
  private localSessionByAcp = new Map<string, string>()
  private activeTurns = new Map<string, ActiveTurnBuffer>()
  private pendingApprovals = new Map<string, PendingAcpApproval>()
  private state: AcpConnectionState
  private mcpCapabilities?: { http?: boolean; sse?: boolean }
  private sessionCapabilities: { load: boolean; resume: boolean } = { load: false, resume: false }
  private abortedLocalSessions = new Set<string>()
  private readonly engineType: AcpEngineType
  private readonly displayName: string

  constructor(
    private store: AppStore,
    private emitEvent: (event: AgentStreamEvent) => void,
    private contextBuilder?: ContextBuilder,
    engineType: AcpEngineType = 'antigravity-acp',
    private snapshotManager?: SnapshotManager,
    private providerRegistry?: ProviderRegistry
  ) {
    this.engineType = engineType
    this.displayName = engineType === 'codex-acp' ? 'Codex ACP' : 'Google Antigravity ACP'
    const cfg = this.getRuntimeConfig()
    this.state = {
      engineType,
      status: 'disconnected',
      command: cfg.command,
      args: cfg.args,
      cliDetected: false,
      configOptions: [],
      availableCommands: [],
      forwardedMcpCount: 0,
      updatedAt: Date.now()
    }
  }

  getEngineType(): AcpEngineType {
    return this.engineType
  }

  private getRuntimeConfig(): AcpRuntimeConfig {
    const settings = this.store.getSettings()
    if (this.engineType === 'codex-acp') {
      return (
        settings.codexAcp ?? {
          command: 'codex-acp',
          args: [],
          forwardMcpServers: true
        }
      )
    }
    return settings.acp
  }

  private setStatus(sessionId: string, status: AgentStatus): void {
    this.store.setSessionStatus(sessionId, status)
    this.emitEvent({ type: 'status_change', sessionId, status })
  }

  getState(): AcpConnectionState {
    const cfg = this.getRuntimeConfig()
    return {
      ...this.state,
      engineType: this.engineType,
      command: cfg.command,
      args: cfg.args
    }
  }

  async checkCli(): Promise<AcpConnectionState> {
    const cfg = this.getRuntimeConfig()
    const defaultBin = this.engineType === 'codex-acp' ? 'codex-acp' : 'agy'
    const configured = cfg.command.trim() || defaultBin
    const discovery =
      this.engineType === 'codex-acp'
        ? await discoverCodexAcpInstallations({ configuredCommand: configured })
        : await discoverAntigravityInstallations({ configuredCommand: configured })

    if (discovery.cliDetected && discovery.resolvedAcpCommand) {
      this.state = {
        ...this.state,
        engineType: this.engineType,
        command: discovery.resolvedAcpCommand,
        args: cfg.args,
        cliDetected: true,
        cliVersion: discovery.cliVersion,
        discovery,
        error: undefined,
        updatedAt: Date.now()
      }
      return this.getState()
    }

    if (this.engineType === 'codex-acp') {
      const installCmd = getOfficialCodexAcpInstallCommand()
      const gErr = createGoogleRpcError(
        'NOT_FOUND',
        `未检测到 Codex ACP 适配器 (${configured})。`,
        'codex-acp',
        {
          hint: `点击「一键安装 Codex ACP」或运行 "${installCmd}" 即可启用 Codex ACP 协议连接。`,
          details: { command: configured, installCommand: installCmd }
        }
      )
      this.state = {
        ...this.state,
        engineType: 'codex-acp',
        status: this.state.status === 'connected' ? 'connected' : 'disconnected',
        command: configured,
        args: cfg.args,
        cliDetected: false,
        discovery,
        error: gErr,
        updatedAt: Date.now()
      }
      return this.getState()
    }

    const desktopInfo = discovery.desktop
    const installCmd = getOfficialAgyInstallCommand()
    const gErr = desktopInfo.detected
      ? createGoogleRpcError(
          'FAILED_PRECONDITION',
          `已自动识别 Google Antigravity Desktop${desktopInfo.version ? ` (v${desktopInfo.version})` : ''}，但本机尚未安装配套的 agy ACP CLI。`,
          'antigravity-acp',
          {
            hint: `Antigravity Desktop 位于 ${desktopInfo.installDir}。点击「一键安装官方 agy CLI」或运行 "${installCmd}" 即可启用 ACP 协议连接。`,
            details: {
              desktopExecutable: desktopInfo.executablePath,
              desktopVersion: desktopInfo.version,
              desktopDataDir: desktopInfo.dataDir,
              installCommand: installCmd
            }
          }
        )
      : createGoogleRpcError(
          'NOT_FOUND',
          `未检测到 Google Antigravity Desktop 客户端或 agy CLI (${configured})。`,
          'antigravity-acp',
          {
            hint: `请先安装 Google Antigravity Desktop / CLI（${installCmd}），或在「设置 → ACP 引擎」中手动指定路径。`,
            details: { command: configured, installCommand: installCmd }
          }
        )

    this.state = {
      ...this.state,
      engineType: 'antigravity-acp',
      status: this.state.status === 'connected' ? 'connected' : 'disconnected',
      command: configured,
      args: cfg.args,
      cliDetected: false,
      discovery,
      error: gErr,
      updatedAt: Date.now()
    }
    return this.getState()
  }

  async connect(workspaceRoot?: string | null): Promise<AcpConnectionState> {
    if (this.proc && this.state.status === 'connected') {
      return this.getState()
    }
    if (this.connectPromise) {
      return this.connectPromise
    }

    this.connectPromise = this.doConnect(workspaceRoot).finally(() => {
      this.connectPromise = null
    })
    return this.connectPromise
  }

  private async doConnect(workspaceRoot?: string | null): Promise<AcpConnectionState> {
    await this.disconnect()
    const cfg = this.getRuntimeConfig()
    const defaultBin = this.engineType === 'codex-acp' ? 'codex-acp' : 'agy'
    const configured = cfg.command.trim() || defaultBin
    const args =
      cfg.args.length > 0
        ? cfg.args
        : this.engineType === 'antigravity-acp'
          ? ['acp']
          : []

    // Guard against accidentally launching GUI Antigravity.exe as stdio JSON-RPC
    if (this.engineType === 'antigravity-acp' && configured.toLowerCase().endsWith('antigravity.exe')) {
      const checked = await this.checkCli()
      if (!checked.cliDetected) {
        return { ...checked, status: 'error' }
      }
    }

    let command = configured
    if (this.engineType === 'antigravity-acp' && configured === 'agy') {
      const discovery = await discoverAntigravityInstallations({ configuredCommand: configured })
      this.state = { ...this.state, discovery }
      if (discovery.resolvedAcpCommand) {
        command = discovery.resolvedAcpCommand
      } else if (discovery.desktop.detected) {
        const checked = await this.checkCli()
        return { ...checked, status: 'error' }
      }
    } else if (this.engineType === 'codex-acp' && configured === 'codex-acp') {
      const discovery = await discoverCodexAcpInstallations({ configuredCommand: configured })
      this.state = { ...this.state, discovery }
      if (discovery.resolvedAcpCommand) {
        command = discovery.resolvedAcpCommand
      }
    }

    this.state = {
      ...this.state,
      status: 'connecting',
      command,
      args,
      error: undefined,
      updatedAt: Date.now()
    }

    try {
      const mergedEnv: Record<string, string> = {}
      for (const [k, v] of Object.entries(process.env)) {
        if (typeof v === 'string') mergedEnv[k] = v
      }
      for (const [k, v] of Object.entries(cfg.env ?? {})) {
        mergedEnv[k] = v
      }
      // Propagate active Windows system proxy (e.g. Clash/VPN on 127.0.0.1:7890) so codex-acp / agy
      // can reach upstream APIs even when global HTTP_PROXY/HTTPS_PROXY env vars are not set.
      injectSystemProxyEnv(mergedEnv)

      const spawnSpec = resolveAcpSpawnSpec(command, args)
      command = spawnSpec.resolvedCommand
      const child = spawn(spawnSpec.file, spawnSpec.args, {
        cwd: workspaceRoot || process.cwd(),
        env: mergedEnv,
        shell: spawnSpec.shell,
        windowsHide: true
      })

      this.proc = child
      this.stdoutBuf = ''
      this.stderrLines = []

      child.stdin.on('error', () => {
        // Ignore EPIPE / broken pipe errors; exit handler will clean up pending RPCs
      })

      child.stdout.on('data', (chunk: Buffer) => {
        this.handleStdoutChunk(chunk.toString('utf8'))
      })

      child.stderr.on('data', (chunk: Buffer) => {
        const text = chunk.toString('utf8').trim()
        if (text) {
          this.stderrLines.push(...text.split(/\r?\n/))
          if (this.stderrLines.length > 40) {
            this.stderrLines = this.stderrLines.slice(-40)
          }
        }
      })

      const spawnPromise = new Promise<void>((resolve, reject) => {
        const onErr = (err: Error): void => {
          child.removeListener('spawn', onSpawn)
          reject(err)
        }
        const onSpawn = (): void => {
          child.removeListener('error', onErr)
          resolve()
        }
        child.once('error', onErr)
        child.once('spawn', onSpawn)
      })

      child.on('exit', (code, signal) => {
        // Ignore stale child process exits after a newer connection has replaced this.proc
        if (this.proc !== child) {
          return
        }
        const exitErr = createGoogleRpcError(
          'UNAVAILABLE',
          `${this.displayName} 进程已退出 (code=${code ?? 'null'}, signal=${signal ?? 'none'})`,
          this.engineType,
          {
            details: {
              exitCode: code,
              signal,
              stderr: this.stderrLines.slice(-8).join('\n')
            }
          }
        )
        const pending = [...this.pendingRpcs.values()]
        this.pendingRpcs.clear()
        for (const p of pending) {
          p.reject(exitErr)
        }
        this.acpSessionByLocal.clear()
        this.localSessionByAcp.clear()
        this.commandsByRemoteSession.clear()
        this.proc = null
        this.state = {
          ...this.state,
          status: 'disconnected',
          error: code && code !== 0 ? exitErr : this.state.error,
          updatedAt: Date.now()
        }
      })

      await spawnPromise

      // Prevent post-spawn child errors from crashing the Electron main process
      child.on('error', () => {
        // Handled cleanly by exit/disconnect lifecycle
      })

      const initRes = (await this.sendRequest('initialize', {
        protocolVersion: 1,
        clientInfo: { name: 'ethans-agent', version: '2.0.0' },
        clientCapabilities: {
          fs: { readTextFile: false, writeTextFile: false },
          terminal: false
        }
      })) as Record<string, unknown>

      const agentInfo = (initRes?.agentInfo ?? {}) as Record<string, unknown>
      const agentCaps = (initRes?.agentCapabilities ?? {}) as Record<string, unknown>
      const rawMcpCaps = (agentCaps.mcpCapabilities ?? undefined) as
        | { http?: boolean; sse?: boolean }
        | undefined
      this.mcpCapabilities = rawMcpCaps
      const rawSessionCaps =
        agentCaps.sessionCapabilities && typeof agentCaps.sessionCapabilities === 'object'
          ? (agentCaps.sessionCapabilities as Record<string, unknown>)
          : undefined
      this.sessionCapabilities = {
        load: Boolean(agentCaps.loadSession),
        resume: Boolean(rawSessionCaps?.resume)
      }

      this.state = {
        ...this.state,
        status: 'connected',
        cliDetected: true,
        protocolVersion:
          typeof initRes?.protocolVersion === 'number' || typeof initRes?.protocolVersion === 'string'
            ? initRes.protocolVersion
            : 1,
        agentName: typeof agentInfo.name === 'string' ? agentInfo.name : this.displayName,
        cliVersion: typeof agentInfo.version === 'string' ? agentInfo.version : this.state.cliVersion,
        error: undefined,
        updatedAt: Date.now()
      }

      // Probe a bootstrap session to discover configOptions (models & thought_level) immediately
      try {
        const mcpServers = cfg.forwardMcpServers
          ? buildAcpMcpServers(this.store.listMcpServers(), this.mcpCapabilities)
          : []
        const probeRes = (await this.sendRequest('session/new', {
          cwd: workspaceRoot || process.cwd(),
          mcpServers
        })) as Record<string, unknown>
        const options = parseAcpConfigOptions(probeRes?.configOptions)
        this.state = {
          ...this.state,
          configOptions: options,
          forwardedMcpCount: mcpServers.length,
          updatedAt: Date.now()
        }
      } catch {
        // Non-fatal: session/new will retry on first prompt
      }

      return this.getState()
    } catch (err) {
      const gErr = normalizeToGoogleRpcError(err, this.engineType, {
        command,
        args,
        stderr: this.stderrLines.slice(-6).join('\n') || undefined
      })
      await this.disconnect()
      this.state = {
        ...this.state,
        status: 'error',
        error: gErr,
        updatedAt: Date.now()
      }
      return this.getState()
    }
  }

  async disconnect(): Promise<AcpConnectionState> {
    if (this.proc) {
      const oldProc = this.proc
      this.proc = null
      try {
        oldProc.stdin.end()
      } catch {
        // Ignore stdin close error
      }
      try {
        oldProc.kill()
      } catch {
        // Ignore kill error
      }
    }
    const disconnectErr = createGoogleRpcError(
      'CANCELLED',
      `${this.displayName} 连接已断开`,
      this.engineType
    )
    const pending = [...this.pendingRpcs.values()]
    this.pendingRpcs.clear()
    for (const p of pending) {
      p.reject(disconnectErr)
    }
    this.acpSessionByLocal.clear()
    this.localSessionByAcp.clear()
    this.commandsByRemoteSession.clear()
    this.activeTurns.clear()
    this.pendingApprovals.clear()
    this.sessionCapabilities = { load: false, resume: false }
    this.state = {
      ...this.state,
      status: 'disconnected',
      updatedAt: Date.now()
    }
    return this.getState()
  }

  private writeJsonLine(payload: Record<string, unknown>): void {
    if (!this.proc || this.proc.killed || !this.proc.stdin.writable) {
      throw createGoogleRpcError(
        'UNAVAILABLE',
        `${this.displayName} 管道未就绪，请先连接 ACP 服务。`,
        this.engineType
      )
    }
    this.proc.stdin.write(`${JSON.stringify(payload)}\n`)
  }

  private sendRequest(
    method: string,
    params?: unknown,
    timeoutMs = 120000,
    options?: { acpSessionId?: string; inactivityBased?: boolean; keepAliveOnSilence?: boolean }
  ): Promise<unknown> {
    const id = this.nextRpcId++
    return new Promise((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout> | null = null
      let silentMinutes = 0

      const clearTimer = (): void => {
        if (timer) {
          clearTimeout(timer)
          timer = null
        }
      }

      const armTimer = (): void => {
        clearTimer()
        timer = setTimeout(() => {
          const entry = this.pendingRpcs.get(id)
          if (!entry) return
          // Never auto-kill an active ACP session/prompt while the child process is still alive!
          // Emit a gentle non-destructive notice instead so long-running tasks are never cut off at 300s.
          if (options?.keepAliveOnSilence && this.proc && !this.proc.killed && this.state.status === 'connected') {
            silentMinutes += Math.max(1, Math.round(timeoutMs / 60000))
            const localId = entry.acpSessionId ? this.localSessionByAcp.get(entry.acpSessionId) : undefined
            const activeTurn = localId ? this.activeTurns.get(localId) : undefined
            if (localId && activeTurn) {
              this.emitEvent({
                type: 'notice',
                sessionId: localId,
                message: `后台仍在执行中（已静默 ${silentMinutes} 分钟，进程正常运行），可继续等待或随时点击「停止」中止。`
              })
            }
            armTimer()
            return
          }
          this.pendingRpcs.delete(id)
          // If a prompt timed out due to dead/disconnected channel, cancel & invalidate stale ACP session
          if (entry.acpSessionId && method === 'session/prompt') {
            try {
              this.sendNotification('session/cancel', { sessionId: entry.acpSessionId })
            } catch {
              // ignore cancel write error
            }
            const localId = this.localSessionByAcp.get(entry.acpSessionId)
            if (localId) {
              this.acpSessionByLocal.delete(localId)
              this.localSessionByAcp.delete(entry.acpSessionId)
            }
          }
          reject(
            createGoogleRpcError(
              'DEADLINE_EXCEEDED',
              options?.inactivityBased
                ? `ACP 长时间无响应（已超过 ${Math.round(timeoutMs / 1000)} 秒无新输出），已自动中止并重置会话通道`
                : `ACP RPC 请求超时: ${method}`,
              this.engineType,
              {
                details: {
                  method,
                  timeoutMs,
                  inactivityBased: Boolean(options?.inactivityBased)
                }
              }
            )
          )
        }, timeoutMs)
      }

      armTimer()

      this.pendingRpcs.set(id, {
        method,
        acpSessionId: options?.acpSessionId,
        inactivityBased: options?.inactivityBased,
        resetTimer: () => {
          silentMinutes = 0
          armTimer()
        },
        pauseTimer: clearTimer,
        clearTimer,
        resolve: (v) => {
          clearTimer()
          resolve(v)
        },
        reject: (e) => {
          clearTimer()
          reject(e)
        }
      })

      try {
        this.writeJsonLine({ jsonrpc: '2.0', id, method, params })
      } catch (err) {
        clearTimer()
        this.pendingRpcs.delete(id)
        reject(err)
      }
    })
  }

  private touchSessionActivity(acpSessionId: string): void {
    if (!acpSessionId) return
    for (const pending of this.pendingRpcs.values()) {
      if (pending.inactivityBased && pending.acpSessionId === acpSessionId) {
        pending.resetTimer()
      }
    }
  }

  private pauseSessionTimer(acpSessionId: string): void {
    if (!acpSessionId) return
    for (const pending of this.pendingRpcs.values()) {
      if (pending.inactivityBased && pending.acpSessionId === acpSessionId) {
        pending.pauseTimer()
      }
    }
  }

  private sendNotification(method: string, params?: unknown): void {
    if (!this.proc || this.proc.killed) return
    this.writeJsonLine({ jsonrpc: '2.0', method, params })
  }

  private handleStdoutChunk(chunk: string): void {
    this.stdoutBuf += chunk
    let newlineIdx = this.stdoutBuf.indexOf('\n')
    while (newlineIdx >= 0) {
      const line = this.stdoutBuf.slice(0, newlineIdx).trim()
      this.stdoutBuf = this.stdoutBuf.slice(newlineIdx + 1)
      if (line) {
        this.handleJsonLine(line)
      }
      newlineIdx = this.stdoutBuf.indexOf('\n')
    }
  }

  private handleJsonLine(line: string): void {
    let msg: Record<string, unknown>
    try {
      msg = JSON.parse(line) as Record<string, unknown>
    } catch {
      return
    }

    // Response to our outbound request
    if ('id' in msg && !('method' in msg)) {
      const resp = msg as unknown as JsonRpcResponse
      const pending = this.pendingRpcs.get(Number(resp.id))
      if (!pending) return
      this.pendingRpcs.delete(Number(resp.id))
      if (resp.error) {
        pending.reject(
          normalizeToGoogleRpcError(
            {
              code: resp.error.code,
              message: resp.error.message,
              error: resp.error.data
            },
            this.engineType,
            { rpcMethod: pending.method, rpcData: resp.error.data }
          )
        )
      } else {
        pending.resolve(resp.result)
      }
      return
    }

    // Inbound request from ACP agent (e.g. session/request_permission)
    if ('id' in msg && typeof msg.method === 'string') {
      const req = msg as unknown as JsonRpcRequest
      this.handleInboundRequest(req)
      return
    }

    // Inbound notification (e.g. session/update)
    if (typeof msg.method === 'string') {
      this.handleNotification(msg.method, msg.params)
    }
  }

  private handleInboundRequest(req: JsonRpcRequest): void {
    if (req.method === 'session/request_permission') {
      const params = (req.params ?? {}) as Record<string, unknown>
      const acpSessionId = String(params.sessionId ?? '')
      const localSessionId = this.localSessionByAcp.get(acpSessionId)
      const turn = localSessionId ? this.activeTurns.get(localSessionId) : undefined
      const toolCall = (params.toolCall ?? {}) as Record<string, unknown>
      const rawOptions = Array.isArray(params.options)
        ? (params.options as Array<Record<string, unknown>>).map((o) => ({
            optionId: String(o.optionId ?? ''),
            kind: typeof o.kind === 'string' ? o.kind : undefined,
            name: typeof o.name === 'string' ? o.name : undefined
          }))
        : []

      const session = localSessionId ? this.store.getSession(localSessionId) : null
      // In auto permission mode, immediately grant allow_once / allow_always
      if (session?.permissionMode === 'auto') {
        const allowOpt =
          rawOptions.find((o) => o.kind?.includes('allow')) ?? rawOptions[0]
        this.writeJsonLine({
          jsonrpc: '2.0',
          id: req.id,
          result: {
            outcome: allowOpt
              ? { outcome: 'selected', optionId: allowOpt.optionId }
              : { outcome: 'cancelled' }
          }
        })
        return
      }

      if (!localSessionId || !turn) {
        this.writeJsonLine({
          jsonrpc: '2.0',
          id: req.id,
          result: { outcome: { outcome: 'cancelled' } }
        })
        return
      }

      const approvalId = `acp_appr_${crypto.randomUUID().slice(0, 8)}`
      const approvalReq: ApprovalRequest = {
        id: approvalId,
        sessionId: localSessionId,
        turnId: turn.turnId,
        toolCallId: String(toolCall.toolCallId ?? approvalId),
        toolName: String(toolCall.title ?? toolCall.kind ?? 'acp_tool'),
        riskLevel: 'exec',
        title: `${this.displayName} 权限确认：${String(toolCall.title ?? '执行操作')}`,
        detail: JSON.stringify(toolCall.rawInput ?? toolCall, null, 2)
      }

      this.pendingApprovals.set(approvalId, {
        request: approvalReq,
        rpcId: req.id,
        options: rawOptions
      })
      // Pause inactivity timeout while waiting for human approval
      this.pauseSessionTimer(acpSessionId)
      this.setStatus(localSessionId, 'awaiting_approval')
      this.emitEvent({ type: 'approval_required', request: approvalReq })
      return
    }

    // Unsupported client callback
    this.writeJsonLine({
      jsonrpc: '2.0',
      id: req.id,
      error: { code: -32601, message: `Method not implemented: ${req.method}` }
    })
  }

  resolveApproval(
    approvalId: string,
    decision: ApprovalDecision,
    suppressResumeStatus = false
  ): boolean {
    const pending = this.pendingApprovals.get(approvalId)
    if (!pending) return false
    this.pendingApprovals.delete(approvalId)

    let outcome: Record<string, unknown> = { outcome: 'cancelled' }
    if (decision === 'reject') {
      const rejectOpt = pending.options.find((o) => o.kind?.includes('reject'))
      outcome = rejectOpt
        ? { outcome: 'selected', optionId: rejectOpt.optionId }
        : { outcome: 'cancelled' }
    } else {
      const preferred =
        decision === 'allow_prefix'
          ? pending.options.find((o) => o.kind === 'allow_always') ??
            pending.options.find((o) => o.kind?.includes('allow'))
          : pending.options.find((o) => o.kind === 'allow_once') ??
            pending.options.find((o) => o.kind?.includes('allow'))
      const chosen = preferred ?? pending.options[0]
      if (chosen) {
        outcome = { outcome: 'selected', optionId: chosen.optionId }
      }
    }

    try {
      this.writeJsonLine({
        jsonrpc: '2.0',
        id: pending.rpcId,
        result: { outcome }
      })
    } catch {
      // Pipe may already be closed
    }
    if (!suppressResumeStatus) {
      const acpSessionId = this.acpSessionByLocal.get(pending.request.sessionId)
      if (acpSessionId) {
        this.touchSessionActivity(acpSessionId)
      }
      this.setStatus(pending.request.sessionId, 'streaming')
    }
    return true
  }

  private appendOrderedBlock(
    turn: ActiveTurnBuffer,
    kind: 'thinking' | 'text',
    delta: string
  ): void {
    const last = turn.orderedBlocks[turn.orderedBlocks.length - 1]
    if (kind === 'thinking') {
      if (last && last.type === 'thinking') {
        last.thinking += delta
      } else {
        turn.orderedBlocks.push({ type: 'thinking', thinking: delta })
      }
    } else {
      if (last && last.type === 'text') {
        last.text += delta
      } else {
        turn.orderedBlocks.push({ type: 'text', text: delta })
      }
    }
  }

  private handleNotification(method: string, params: unknown): void {
    if (method !== 'session/update' || !params || typeof params !== 'object') return
    const p = params as Record<string, unknown>
    const acpSessionId = String(p.sessionId ?? '')
    // Any live session/update proves the ACP turn is actively making progress: reset inactivity timer
    this.touchSessionActivity(acpSessionId)
    const localSessionId = this.localSessionByAcp.get(acpSessionId)
    const update = (p.update ?? {}) as Record<string, unknown>
    const kind = String(update.sessionUpdate ?? '')

    if (kind === 'config_option_update') {
      const options = parseAcpConfigOptions(update.configOptions)
      this.state = { ...this.state, configOptions: options, updatedAt: Date.now() }
      if (localSessionId) {
        this.emitEvent({ type: 'acp_config_options', sessionId: localSessionId, engineType: this.engineType, configOptions: options })
      }
      return
    }

    if (kind === 'available_commands_update') {
      const commands = parseAcpAvailableCommands(update.availableCommands)
      if (acpSessionId) this.commandsByRemoteSession.set(acpSessionId, commands)
      this.state = { ...this.state, availableCommands: commands, updatedAt: Date.now() }
      this.emitEvent({
        type: 'acp_available_commands',
        sessionId: localSessionId ?? '',
        engineType: this.engineType,
        commands
      })
      return
    }

    if (kind === 'session_info_update' || kind === 'title_update') {
      const rawTitle = typeof update.title === 'string' ? update.title : ''
      const cleanTitle = sanitizeGeneratedTitle(rawTitle)
      if (localSessionId && cleanTitle) {
        const sess = this.store.getSession(localSessionId)
        if (sess && !sess.titleLockedByUser && sess.title !== cleanTitle) {
          this.store.updateSession(localSessionId, { title: cleanTitle })
          this.emitEvent({ type: 'session_title_updated', sessionId: localSessionId, title: cleanTitle })
        }
      }
      return
    }

    if (kind === 'usage_update') {
      const used = typeof update.used === 'number' ? update.used : 0
      const size = typeof update.size === 'number' ? update.size : 0
      if (size > 0) {
        this.state = {
          ...this.state,
          contextUsage: { used, size, updatedAt: Date.now() },
          updatedAt: Date.now()
        }
        if (localSessionId) {
          this.store.updateSession(localSessionId, { estimatedTokens: used })
          this.emitEvent({
            type: 'acp_context_usage',
            sessionId: localSessionId,
            engineType: this.engineType,
            used,
            size
          })
        }
      }
      return
    }

    if (!localSessionId) return
    const turn = this.activeTurns.get(localSessionId)
    if (!turn) return

    if (kind === 'agent_thought_chunk') {
      const content = (update.content ?? {}) as Record<string, unknown>
      const delta = typeof content.text === 'string' ? content.text : ''
      if (delta) {
        turn.thinkingText += delta
        this.appendOrderedBlock(turn, 'thinking', delta)
        this.emitEvent({
          type: 'thinking_delta',
          sessionId: localSessionId,
          turnId: turn.turnId,
          delta
        })
      }
    } else if (kind === 'agent_message_chunk') {
      const content = (update.content ?? {}) as Record<string, unknown>
      const delta = typeof content.text === 'string' ? content.text : ''
      if (delta) {
        turn.assistantText += delta
        this.appendOrderedBlock(turn, 'text', delta)
        this.emitEvent({
          type: 'text_delta',
          sessionId: localSessionId,
          turnId: turn.turnId,
          delta
        })
      }
    } else if (kind === 'tool_call') {
      const toolCallId = String(update.toolCallId ?? `acp_tc_${Date.now()}`)
      const name = String(update.title ?? update.kind ?? 'acp_tool')
      const input =
        update.rawInput && typeof update.rawInput === 'object'
          ? (update.rawInput as Record<string, unknown>)
          : {}
      turn.tools.set(toolCallId, {
        id: toolCallId,
        name,
        input,
        output: '',
        startedAt: Date.now()
      })
      turn.orderedBlocks.push({
        type: 'tool_call',
        id: toolCallId,
        name,
        input
      })
      this.setStatus(localSessionId, 'executing_tools')
      this.emitEvent({
        type: 'tool_call_start',
        sessionId: localSessionId,
        turnId: turn.turnId,
        toolCallId,
        name,
        input
      })
    } else if (kind === 'tool_call_update') {
      const toolCallId = String(update.toolCallId ?? '')
      const existing = turn.tools.get(toolCallId)
      const status = String(update.status ?? '')
      const rawOut =
        typeof update.rawOutput === 'string'
          ? update.rawOutput
          : update.rawOutput
            ? JSON.stringify(update.rawOutput, null, 2)
            : ''
      if (existing && rawOut) {
        existing.output = rawOut
        this.emitEvent({
          type: 'tool_output_delta',
          sessionId: localSessionId,
          turnId: turn.turnId,
          toolCallId,
          chunk: rawOut,
          replace: true
        })
      }
      if (existing && (status === 'completed' || status === 'failed')) {
        existing.isError = status === 'failed'
        this.emitEvent({
          type: 'tool_call_end',
          sessionId: localSessionId,
          turnId: turn.turnId,
          toolCallId,
          name: existing.name,
          output: existing.output || (status === 'completed' ? '已完成' : '执行失败'),
          isError: existing.isError,
          durationMs: Date.now() - existing.startedAt
        })
      }
    }
  }

  private shouldFallbackToNewSession(err: unknown): boolean {
    const gErr = normalizeToGoogleRpcError(err, this.engineType)
    if (
      gErr.status === 'UNAVAILABLE' ||
      gErr.status === 'DEADLINE_EXCEEDED' ||
      gErr.status === 'CANCELLED' ||
      gErr.status === 'UNAUTHENTICATED' ||
      gErr.status === 'RESOURCE_EXHAUSTED'
    ) {
      return false
    }
    if (
      gErr.status === 'NOT_FOUND' ||
      gErr.status === 'UNIMPLEMENTED' ||
      gErr.status === 'INVALID_ARGUMENT'
    ) {
      return true
    }
    const serialized = `${gErr.message} ${gErr.rawMessage ?? ''} ${JSON.stringify(gErr.details ?? '')}`.toLowerCase()
    return (
      serialized.includes('no rollout') ||
      serialized.includes('not found') ||
      serialized.includes('does not exist') ||
      serialized.includes('unknown session') ||
      serialized.includes('session not found') ||
      serialized.includes('method not found') ||
      serialized.includes('unsupported')
    )
  }

  private async ensureAcpSession(
    localSessionId: string,
    workspaceRoot: string | null
  ): Promise<EnsuredAcpSession> {
    const existing = this.acpSessionByLocal.get(localSessionId)
    if (existing && this.proc && !this.proc.killed) {
      return { acpSessionId: existing, isNewAcpSession: false, restored: false }
    }

    const inflight = this.ensureSessionPromises.get(localSessionId)
    if (inflight) {
      return inflight
    }

    const task = this.doEnsureAcpSession(localSessionId, workspaceRoot).finally(() => {
      if (this.ensureSessionPromises.get(localSessionId) === task) {
        this.ensureSessionPromises.delete(localSessionId)
      }
    })
    this.ensureSessionPromises.set(localSessionId, task)
    return task
  }

  private async doEnsureAcpSession(
    localSessionId: string,
    workspaceRoot: string | null
  ): Promise<EnsuredAcpSession> {
    const existing = this.acpSessionByLocal.get(localSessionId)
    if (existing && this.proc && !this.proc.killed) {
      return { acpSessionId: existing, isNewAcpSession: false, restored: false }
    }

    const state = await this.connect(workspaceRoot)
    if (state.status !== 'connected') {
      throw (
        state.error ??
        createGoogleRpcError(
          'UNAVAILABLE',
          `无法连接到 ${this.displayName} 服务`,
          this.engineType
        )
      )
    }

    const cfg = this.getRuntimeConfig()
    const mcpServers = cfg.forwardMcpServers
      ? buildAcpMcpServers(this.store.listMcpServers(), this.mcpCapabilities)
      : []
    const cwd = workspaceRoot || process.cwd()

    // Try to restore an existing persisted ACP session (e.g. after network hiccup, timeout, or app restart)
    // before falling back to session/new, so upstream conversation context is preserved losslessly.
    const savedSession = this.store.getSession(localSessionId)
    const savedAcpSessionId = savedSession?.acpSessionId?.trim()
    let acpSessionId = ''
    let options: AcpConfigOption[] = []
    let restored = false

    if (savedAcpSessionId && (this.sessionCapabilities.resume || this.sessionCapabilities.load)) {
      const restoreMethods: Array<'session/resume' | 'session/load'> = []
      if (this.sessionCapabilities.resume) restoreMethods.push('session/resume')
      if (this.sessionCapabilities.load) restoreMethods.push('session/load')

      for (const method of restoreMethods) {
        try {
          const restoreRes = (await this.sendRequest(
            method,
            {
              sessionId: savedAcpSessionId,
              cwd,
              mcpServers
            },
            30000
          )) as Record<string, unknown> | null | undefined

          acpSessionId =
            typeof restoreRes?.sessionId === 'string' && restoreRes.sessionId.trim()
              ? restoreRes.sessionId.trim()
              : savedAcpSessionId
          options = parseAcpConfigOptions(restoreRes?.configOptions)
          restored = true
          break
        } catch (restoreErr) {
          // Never overwrite or discard a persisted acpSessionId on transient/network/auth failures:
          // surface the error so the user can retry and resume the original thread once connectivity returns.
          if (!this.shouldFallbackToNewSession(restoreErr)) {
            throw restoreErr
          }
          // Unrecoverable session error (e.g. rollout not found / unsupported): try next method or fall back to session/new
        }
      }
    }

    if (!restored) {
      const res = (await this.sendRequest('session/new', {
        cwd,
        mcpServers
      })) as Record<string, unknown>

      acpSessionId = String(res?.sessionId ?? '')
      if (!acpSessionId) {
        throw createGoogleRpcError(
          'INTERNAL',
          'ACP session/new 未返回有效的 sessionId',
          this.engineType,
          { details: { response: res } }
        )
      }
      options = parseAcpConfigOptions(res?.configOptions)
    }

    const currentSession = this.store.getSession(localSessionId)
    if (!currentSession || currentSession.engineType !== this.engineType ||
        currentSession.workspaceId !== savedSession?.workspaceId || currentSession.agentPresetId !== savedSession?.agentPresetId) {
      this.commandsByRemoteSession.delete(acpSessionId)
      throw createGoogleRpcError('FAILED_PRECONDITION', '会话配置已更改，请重新打开指令菜单或重试', this.engineType)
    }
    this.acpSessionByLocal.set(localSessionId, acpSessionId)
    this.localSessionByAcp.set(acpSessionId, localSessionId)
    if (savedAcpSessionId !== acpSessionId || !restored) {
      this.store.updateSession(localSessionId, {
        acpSessionId,
        ...(!restored ? { acpSessionNeedsHistory: true } : {})
      })
    }

    if (options.length > 0) {
      this.state = {
        ...this.state,
        configOptions: options,
        forwardedMcpCount: mcpServers.length,
        updatedAt: Date.now()
      }
      this.emitEvent({ type: 'acp_config_options', sessionId: localSessionId, engineType: this.engineType, configOptions: options })
    }

    // Apply user's pre-selected model / thought_level if present on session
    const session = this.store.getSession(localSessionId)
    if (session) {
      const modelOpt = options.find((o) => o.category === 'model' || o.id === 'model')
      if (modelOpt && session.modelId && session.modelId !== modelOpt.currentValue) {
        await this.setConfigOption(localSessionId, modelOpt.id, session.modelId).catch(() => {})
      } else if (modelOpt && !session.modelId && modelOpt.currentValue) {
        this.store.updateSession(localSessionId, { modelId: modelOpt.currentValue })
      }

      const thoughtOpt = options.find(
        (o) =>
          o.category === 'thought_level' ||
          o.id === 'thought_level' ||
          o.id === 'reasoning_effort' ||
          o.id === 'effort'
      )
      if (
        thoughtOpt &&
        session.thinkingLevel &&
        session.thinkingLevel !== 'auto' &&
        session.thinkingLevel !== thoughtOpt.currentValue
      ) {
        await this.setConfigOption(localSessionId, thoughtOpt.id, session.thinkingLevel).catch(
          () => {}
        )
      }
    }

    return { acpSessionId, isNewAcpSession: !restored, restored }
  }

  async getSessionCommands(localSessionId: string): Promise<AcpSlashCommand[]> {
    const detail = this.store.getSession(localSessionId)
    if (!detail || detail.engineType !== this.engineType) return []
    const workspace = this.store.getWorkspace(detail.workspaceId)
    const { acpSessionId } = await this.ensureAcpSession(localSessionId, workspace?.rootPath ?? null)
    return this.commandsByRemoteSession.get(acpSessionId) ?? []
  }

  async setConfigOption(
    localSessionId: string,
    configId: string,
    value: string
  ): Promise<{ ok: boolean; state?: AcpConnectionState; error?: GoogleRpcError }> {
    try {
      const session = this.store.getSession(localSessionId)
      const ws = session ? this.store.getWorkspace(session.workspaceId) : undefined
      const { acpSessionId } = await this.ensureAcpSession(localSessionId, ws?.rootPath ?? null)

      const res = (await this.sendRequest('session/set_config_option', {
        sessionId: acpSessionId,
        configId,
        value
      })) as Record<string, unknown>

      const options = parseAcpConfigOptions(res?.configOptions)
      if (options.length > 0) {
        this.state = { ...this.state, configOptions: options, updatedAt: Date.now() }
        this.emitEvent({
          type: 'acp_config_options',
          sessionId: localSessionId,
          engineType: this.engineType,
          configOptions: options
        })
      }

      if (configId === 'model') {
        this.store.updateSession(localSessionId, { modelId: value })
      } else if (
        configId === 'thought_level' ||
        configId === 'reasoning_effort' ||
        configId === 'effort'
      ) {
        this.store.updateSession(localSessionId, { thinkingLevel: value })
      }

      return { ok: true, state: this.getState() }
    } catch (err) {
      const gErr = normalizeToGoogleRpcError(err, this.engineType, { configId, value })
      return { ok: false, error: gErr }
    }
  }

  async runPrompt(params: {
    turnId?: string
    sessionId: string
    userText: string
    attachments?: { files: string[]; images: ImageContentBlock[]; skills?: string[] }
    skipAppendUserMessage?: boolean
    controlOnly?: boolean
    commandLabel?: string
  }): Promise<string> {
    const session = this.store.getSession(params.sessionId)
    if (!session) {
      throw createGoogleRpcError('NOT_FOUND', `未找到会话: ${params.sessionId}`, this.engineType)
    }
    const workspace = this.store.getWorkspace(session.workspaceId)
    const workspaceRoot = workspace?.rootPath ?? null

    const turnId = params.turnId ?? `acp_turn_${crypto.randomUUID().slice(0, 10)}`
    if(!params.controlOnly&&!this.store.hasRun(params.sessionId,turnId))this.store.recordRun(params.sessionId,turnId,'running')
    const expandedSkills = this.contextBuilder?.expandSkillAttachments(
      workspaceRoot,
      params.attachments?.skills
    )

    // Lock engine permanently once conversation starts
    this.store.lockSessionEngine(params.sessionId)

    // Default behavior: immediately update session title at the start of each turn
    const turnStartRename = !params.skipAppendUserMessage && !params.controlOnly && params.userText.trim()
      ? applyTurnStartTitle({
          sessionId: params.sessionId,
          userText: params.userText,
          store: this.store,
          emitEvent: this.emitEvent
        })
      : null

    let currentUserMessageId: string | undefined
    if (!params.skipAppendUserMessage && !params.controlOnly) {
      const userBlocks: ContentBlock[] = []
      const skillHeader =
        expandedSkills && expandedSkills.names.length > 0
          ? `[使用技能: ${expandedSkills.names.join('、')}]\n\n`
          : ''
      const fileHeader =
        params.attachments?.files && params.attachments.files.length > 0
          ? `[引用文件: ${params.attachments.files.join(', ')}]\n\n`
          : ''
      const fullText = `${params.commandLabel?params.commandLabel+'\n':''}${skillHeader}${fileHeader}${params.userText}`.trim()
      if (fullText) userBlocks.push({ type: 'text', text: fullText })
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
      currentUserMessageId = userMsg.id
      this.store.appendMessage(userMsg)
    }

    this.setStatus(params.sessionId, 'streaming')

    if (this.activeTurns.has(params.sessionId)) {
      this.abortSession(params.sessionId)
    }

    let turnBuf: ActiveTurnBuffer | null = null
    let effectiveText = ''

    const persistTurnIfNeeded = (buf: ActiveTurnBuffer): void => {
      if(params.controlOnly)return
      const blocks: ContentBlock[] = buf.orderedBlocks.length > 0 ? buf.orderedBlocks : []
      if (blocks.length === 0) {
        if (buf.thinkingText) blocks.push({ type: 'thinking', thinking: buf.thinkingText })
        for (const tool of buf.tools.values()) {
          blocks.push({ type: 'tool_call', id: tool.id, name: tool.name, input: tool.input })
        }
        if (buf.assistantText) blocks.push({ type: 'text', text: buf.assistantText })
      }
      const latestSession = this.store.getSession(params.sessionId)
      if (blocks.length > 0) {
        const modelLabel = latestSession?.modelId || this.displayName
        this.store.appendMessage({
          id: crypto.randomUUID(),
          sessionId: params.sessionId,
          turnId: buf.turnId,
          role: 'assistant',
          blocks,
          providerId: this.engineType,
          modelId: modelLabel,
          createdAt: Date.now()
        })
        const estIn = Math.max(1, Math.ceil((effectiveText.length || 40) / 3))
        const estOut = Math.max(
          1,
          Math.ceil((buf.thinkingText.length + buf.assistantText.length) / 3)
        )
        this.store.recordUsage({
          sessionId: params.sessionId,
          sessionTitle: latestSession?.title || '新对话',
          engineType: this.engineType,
          providerId: this.engineType,
          modelId: modelLabel,
          inputTokens: estIn,
          outputTokens: estOut,
          estimated: true
        })
      }
      if (buf.tools.size > 0) {
        const resultBlocks: ContentBlock[] = [...buf.tools.values()].map((t) => ({
          type: 'tool_result',
          toolCallId: t.id,
          name: t.name,
          output: t.output || '已完成',
          isError: t.isError
        }))
        this.store.appendMessage({
          id: crypto.randomUUID(),
          sessionId: params.sessionId,
          turnId: buf.turnId,
          role: 'user',
          blocks: resultBlocks,
          createdAt: Date.now()
        })
      }
    }

    const preTurnBaseline =
      this.snapshotManager && workspaceRoot ? captureWorkspaceBaseline(workspaceRoot) : null

    const recordWorkspaceChanges = (): void => {
      if (!this.snapshotManager || !workspaceRoot || !preTurnBaseline) return
      try {
        const changes = this.snapshotManager.diffWorkspaceAndRecord({
          sessionId: params.sessionId,
          turnId,
          workspaceRoot,
          baseline: preTurnBaseline
        })
        for (const change of changes) {
          this.emitEvent({ type: 'file_changed', change })
        }
      } catch {
        // Non-fatal: do not interrupt turn completion if diff scanning fails
      }
    }

    try {
      this.abortedLocalSessions.delete(params.sessionId)
      const ensured = await this.ensureAcpSession(params.sessionId, workspaceRoot)
      if (this.abortedLocalSessions.delete(params.sessionId)) {
        throw createGoogleRpcError(
          'CANCELLED',
          `${this.displayName} 本轮请求已中止`,
          this.engineType
        )
      }
      const acpSessionId = ensured.acpSessionId
      turnBuf = {
        localSessionId: params.sessionId,
        acpSessionId,
        turnId,
        thinkingText: '',
        assistantText: '',
        orderedBlocks: [],
        tools: new Map()
      }
      this.activeTurns.set(params.sessionId, turnBuf)

      if (params.skipAppendUserMessage) {
        const latest = this.store.getSession(params.sessionId)
        const lastUser = [...(latest?.messages ?? [])].reverse().find((message) =>
          message.role === 'user' && message.blocks.some((block) => block.type === 'text' || block.type === 'image') &&
          !message.blocks.some((block) => block.type === 'tool_result')
        )
        currentUserMessageId = lastUser?.id
        effectiveText =
          lastUser?.blocks
            .filter((b) => b.type === 'text')
            .map((b) => (b.type === 'text' ? b.text : ''))
            .join('\n') || '请继续'
      } else {
        effectiveText = params.userText
      }

      const isNativeSlashCommand = /^\/[a-z][\w-]*(?:\s|$)/i.test(effectiveText.trim())
      let deliveredLocalHistory = false
      const buildPromptParts = (isNewAcpSession: boolean): Array<Record<string, unknown>> => {
        const parts: Array<Record<string, unknown>> = []
        deliveredLocalHistory = false

        // Preserve native Antigravity slash commands (e.g. /plan, /compact, /goal) verbatim as the first part
        if (isNativeSlashCommand) {
          parts.push({ type: 'text', text: effectiveText.trim() })
        } else {
          if (isNewAcpSession || this.store.getSession(params.sessionId)?.acpSessionNeedsHistory) {
            if (this.engineType === 'codex-acp') {
              parts.push({
                type: 'text',
                text: CODEX_NATURAL_STYLE_DIRECTIVE
              })
            }
            if (this.contextBuilder) {
              const personaSection = this.contextBuilder.buildAgentPersonaSection(session.agentPresetId)
              if (personaSection) {
                parts.push({
                  type: 'text',
                  text: `<agent_persona>\n${personaSection}\n</agent_persona>`
                })
              }
              const memorySection = this.contextBuilder.buildMemorySection(session.workspaceId)
              if (memorySection) {
                parts.push({
                  type: 'text',
                  text: `<user_memory>\n${memorySection}\n</user_memory>`
                })
              }
            }
            // Fallback context recovery: if a brand-new ACP session had to be created for an existing
            // conversation (e.g. engine lacks resume/load or rollout expired), replay local history so context is never lost.
            const latestSession = this.store.getSession(params.sessionId)
            const latestMessages = latestSession?.messages ?? []
            const historyRecovery = buildAcpHistoryRecoveryPrompt(latestMessages, currentUserMessageId)
            if (historyRecovery) {
              const workspaceLabel = workspaceRoot ? `当前工作区：${workspaceRoot}\n` : ''
              const plan = latestSession?.taskPlan
              const planText = this.contextBuilder?.buildTaskPlanSection(plan)
              const facts = extractCompactionFacts(
                latestMessages,
                plan,
                latestSession?.changes.filter((c) => !c.undone).map((c) => c.relativePath)
              )
              const factLines: string[] = []
              if (facts.filePaths.length > 0) {
                factLines.push(`- 已涉及/修改文件：${facts.filePaths.map((p) => `\`${p}\``).join(', ')}`)
              }
              if (facts.failures.length > 0) {
                factLines.push(`- 历史失败与报错（勿重复踩坑）：\n  - ${facts.failures.join('\n  - ')}`)
              }
              if (facts.unresolvedTasks.length > 0) {
                factLines.push(`- 未完成任务项：\n  - ${facts.unresolvedTasks.join('\n  - ')}`)
              }
              const factBlock =
                factLines.length > 0
                  ? `<session_recovery_facts>\n${factLines.join('\n')}\n</session_recovery_facts>`
                  : ''
              const header = [workspaceLabel, planText, factBlock].filter(Boolean).join('\n\n')
              if (header) parts.push({ type: 'text', text: header })
              parts.push({ type: 'text', text: historyRecovery })
              this.emitEvent({ type: 'notice', sessionId: params.sessionId, message: '已从本地记录恢复对话上下文' })
            }
            deliveredLocalHistory = true
          } else {
            const hint = buildAcpContinuityHint(this.store.getSession(params.sessionId)?.messages ?? [], currentUserMessageId)
            if (hint) parts.push({ type: 'text', text: hint })
          }
          if (expandedSkills?.promptBlock) {
            parts.push({
              type: 'text',
              text: `请遵循以下用户显式调用的技能指令完成本轮请求：\n${expandedSkills.promptBlock}`
            })
          }
          if (params.attachments?.files && params.attachments.files.length > 0) {
            const expandedFiles = this.contextBuilder
              ? this.contextBuilder.expandFileMentions(workspaceRoot, params.attachments.files)
              : ''
            parts.push({
              type: 'text',
              text: expandedFiles
                ? `[引用文件: ${params.attachments.files.join(', ')}]\n\n${expandedFiles}`
                : `[引用文件: ${params.attachments.files.join(', ')}]`
            })
          }
          if (effectiveText.trim()) {
            parts.push({ type: 'text', text: effectiveText })
          }
        }
        for (const img of params.attachments?.images ?? []) {
          parts.push({
            type: 'image',
            mimeType: img.mimeType,
            data: img.base64
          })
        }
        return parts
      }

      const promptParts = buildPromptParts(ensured.isNewAcpSession)

      // Use sliding inactivity timeout (5 min of total silence) instead of a fixed wall-clock cap,
      // so long-running multi-tool turns never falsely hit 504 DEADLINE_EXCEEDED while actively working.
      let result: Record<string, unknown>
      try {
        result = (await this.sendRequest(
          'session/prompt',
          {
            sessionId: acpSessionId,
            prompt: promptParts
          },
          300000,
          { acpSessionId, inactivityBased: true, keepAliveOnSilence: true }
        )) as Record<string, unknown>
      } catch (firstErr) {
        const gFirst = normalizeToGoogleRpcError(firstErr, this.engineType)
        const noOutputYet =
          !turnBuf.thinkingText && !turnBuf.assistantText && turnBuf.tools.size === 0
        const pipeDropped = !this.proc || this.proc.killed || this.state.status !== 'connected'
        const errorText = `${gFirst.message} ${gFirst.rawMessage ?? ''} ${JSON.stringify(gFirst.details ?? '')}`
        const sessionExpired = ['NOT_FOUND', 'INVALID_ARGUMENT', 'INTERNAL'].includes(gFirst.status) &&
          /unknown (?:session|thread)|(?:session|thread) (?:not found|expired)|no rollout found/i.test(errorText)
        if (noOutputYet && (sessionExpired || (gFirst.status === 'UNAVAILABLE' && pipeDropped))) {
          this.invalidateSession(params.sessionId)
          if (sessionExpired) {
            this.store.updateSession(params.sessionId, { acpSessionId: undefined, acpSessionNeedsHistory: true })
          }
          const recovered = await this.ensureAcpSession(params.sessionId, workspaceRoot)
          turnBuf.acpSessionId = recovered.acpSessionId
          // Re-register turnBuf because doConnect() -> disconnect() clears activeTurns
          this.activeTurns.set(params.sessionId, turnBuf)
          const retryPromptParts = buildPromptParts(recovered.isNewAcpSession)
          result = (await this.sendRequest(
            'session/prompt',
            {
              sessionId: recovered.acpSessionId,
              prompt: retryPromptParts
            },
            300000,
            { acpSessionId: recovered.acpSessionId, inactivityBased: true, keepAliveOnSilence: true }
          )) as Record<string, unknown>
        } else {
          throw firstErr
        }
      }

      persistTurnIfNeeded(turnBuf)
      recordWorkspaceChanges()

      const aborted = result?.stopReason === 'cancelled'
      if (!aborted && deliveredLocalHistory) {
        this.store.updateSession(params.sessionId, { acpSessionNeedsHistory: false })
      }
      this.setStatus(params.sessionId, aborted ? 'aborted' : 'idle')
      this.emitEvent({ type: 'turn_complete', sessionId: params.sessionId, turnId, aborted })
      if (
        !aborted &&
        !isNativeSlashCommand &&
        !turnStartRename?.explicit &&
        (effectiveText.trim() || turnBuf.assistantText.trim())
      ) {
        void generateAndApplyTurnTitle({
          sessionId: params.sessionId,
          userText: effectiveText,
          assistantText: turnBuf.assistantText,
          store: this.store,
          emitEvent: this.emitEvent,
          providerRegistry: this.providerRegistry
        })
      }
      return turnId
    } catch (err) {
      if (turnBuf && (turnBuf.thinkingText || turnBuf.assistantText || turnBuf.tools.size > 0)) {
        persistTurnIfNeeded(turnBuf)
      }
      recordWorkspaceChanges()
      const gErr = normalizeToGoogleRpcError(err, this.engineType)
      const aborted = gErr.status === 'CANCELLED'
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
      if (turnBuf && this.activeTurns.get(params.sessionId) === turnBuf) {
        this.activeTurns.delete(params.sessionId)
      }
    }
  }

  abortSession(localSessionId: string): void {
    this.abortedLocalSessions.add(localSessionId)
    const acpSessionId = this.acpSessionByLocal.get(localSessionId)
    const interruptedPrompts = acpSessionId
      ? [...this.pendingRpcs].filter(([, pending]) =>
          pending.method === 'session/prompt' && pending.acpSessionId === acpSessionId
        )
      : []
    const cancelPendingPrompt = (): void => {
      const cancelErr = createGoogleRpcError(
        'CANCELLED',
        `${this.displayName} 本轮请求已中止`,
        this.engineType
      )
      for (const [id, pending] of interruptedPrompts) {
        if (this.pendingRpcs.get(id) === pending) {
          // A timed-out cancellation must not reuse a still-running remote session.
          this.invalidateSession(localSessionId)
          if (this.store.getSession(localSessionId)) {
            this.store.updateSession(localSessionId, { acpSessionId: undefined, acpSessionNeedsHistory: true })
          }
          this.pendingRpcs.delete(id)
          pending.reject(cancelErr)
        }
      }
    }

    if (this.activeTurns.has(localSessionId) || interruptedPrompts.length > 0) {
      this.setStatus(localSessionId, 'aborted')
    }

    if (acpSessionId) {
      let sent = false
      try {
        this.sendNotification('session/cancel', { sessionId: acpSessionId })
        sent = true
      } catch {
        // Pipe already broken: cancel pending RPC immediately
        cancelPendingPrompt()
      }
      if (sent && interruptedPrompts.length > 0) {
        // Short grace window so upstream can honor session/cancel cleanly, then immediately unlock UI & turn lock
        const timer = setTimeout(() => {
          cancelPendingPrompt()
        }, 350)
        timer.unref?.()
      }
    }
    for (const [id, pending] of this.pendingApprovals.entries()) {
      if (pending.request.sessionId === localSessionId) {
        this.resolveApproval(id, 'reject', true)
      }
    }
  }

  invalidateSession(localSessionId: string): void {
    const acpSessionId = this.acpSessionByLocal.get(localSessionId)
    if (acpSessionId) {
      this.acpSessionByLocal.delete(localSessionId)
      this.commandsByRemoteSession.delete(acpSessionId)
      this.localSessionByAcp.delete(acpSessionId)
    }
  }
}
