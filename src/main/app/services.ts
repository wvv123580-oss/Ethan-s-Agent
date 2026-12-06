import type { AgentStreamEvent } from '../../shared/types/agent'
import { AntigravityAcpManager } from '../acp/client'
import { ContextBuilder } from '../agent/context-builder'
import path from 'node:path'
import { DevelopmentService } from '../agent/development-service'
import { AgentLoop } from '../agent/loop'
import { PermissionAuditLog } from '../agent/permission-audit'
import { SnapshotManager } from '../agent/snapshot-manager'
import { TurnTelemetryStore } from '../agent/turn-telemetry'
import { DiagnosticsChecker } from '../diagnostics/checker'
import { MarketplaceService } from '../marketplace/service'
import { WorkspacePreviewServer } from '../workspace/preview-server'
import { McpManager } from '../mcp/manager'
import { ProviderRegistry } from '../providers/registry'
import { QuotaService } from '../quota/service'
import { ScheduleRunner } from '../scheduler/runner'
import { SecretVault } from '../storage/secret-vault'
import { AppStore } from '../storage/store'
import { createDocumentTools } from '../tools/docs'
import { createFsTools } from '../tools/fs'
import { createMemoryTools } from '../tools/memory'
import { createTaskPlanTool } from '../tools/plan'
import { createSessionTitleTool } from '../tools/session'
import { ToolRegistry } from '../tools/registry'
import { createReviewModel } from '../tools/review-model'
import { createWorkspaceReviewTool } from '../tools/workspace-review'
import { CommandRunner } from '../tools/shell'
import { createWebFetchTool } from '../tools/web/fetch'
import { createLocalPageReviewTool } from '../tools/web/local-page-review'
import { createWebSearchTool } from '../tools/web/search'
import {WorkflowService} from '../agent/workflow-service'
import {LocalBrowserService} from '../tools/web/browser-interaction'
import {createProjectIndexTool} from '../tools/project-index'

/** Composition root for application services; does not create windows or start background work. */
export function createApplicationServices(
  dataDir: string,
  sendEvent: (event: AgentStreamEvent) => void,
  appVersion: string
) {
  const vault = new SecretVault(dataDir)
  const store = new AppStore(dataDir, vault)
  const emitEvent = (event: AgentStreamEvent): void => {
    // Control command is an internal stage of one submission, not a second UI turn.
    if ('turnId' in event && event.turnId?.endsWith(':command')) return
    if(event.type==='turn_complete'){
      const phase=event.stepLimitReached?'paused':event.aborted?'interrupted':store.getSession(event.sessionId)?.status==='error'?'failed':'completed'
      store.recordRun(event.sessionId,event.turnId,phase,event.stepLimitReached?'已达到步数上限，可继续执行':undefined)
    }
    sendEvent(event)
  }
  const providerRegistry = new ProviderRegistry(store, vault)
  const snapshotManager = new SnapshotManager(store)
  const contextBuilder = new ContextBuilder(store, dataDir)
  const commandRunner = new CommandRunner()
  const toolRegistry = new ToolRegistry()
  const mcpManager = new McpManager(store, toolRegistry)
  const reviewModel = createReviewModel(store, providerRegistry)
  const workflowService=new WorkflowService(path.join(dataDir,'workflow-v1'),store,toolRegistry)
  const browserService=new LocalBrowserService(path.join(dataDir,'browser-evidence'),reviewModel)
  contextBuilder.workflowContext=sid=>workflowService.context(sid)
  contextBuilder.workflowExhausted=sid=>workflowService.exhausted(sid)
  const developmentService = new DevelopmentService(path.join(dataDir,'development'),store,snapshotManager,reviewModel,root=>contextBuilder.discoverRulesAndSkills(root).rules.filter(rule=>rule.enabled).map(rule=>rule.content).join('\n\n'))

  toolRegistry.registerMany([
    ...createFsTools(snapshotManager, (change) => {
      emitEvent({ type: 'file_changed', change })
    }),
    ...createDocumentTools(),
    ...createMemoryTools(store),
    createTaskPlanTool({
      onUpdatePlan: (sessionId, items) => {
        store.setSessionTaskPlan(sessionId, items)
        emitEvent({ type: 'task_plan_update', sessionId, items })
      }
    }),
    createSessionTitleTool({
      onRenameSession: (sessionId, title) => {
        store.updateSession(sessionId, { title })
        emitEvent({ type: 'session_title_updated', sessionId, title })
        agentLoop.markRenamedInTurn(sessionId)
      }
    }),
    ...commandRunner.createTools(() => store.getSettings()),
    createWebSearchTool(store, vault),
    createWebFetchTool(),
    createLocalPageReviewTool(reviewModel),
    createWorkspaceReviewTool(reviewModel),
    ...workflowService.tools(),
    browserService.tool(),
    createProjectIndexTool(),
    {
      definition: {
        name:'delegate_development',riskLevel:'exec',
        description:'将最多 3 个开发任务交给独立上下文助手，在独立 Git worktree 生成补丁。最多并发 2 个，每次请求输出上限 2000 token，每组最多 18 次请求、共享 12000 输出 token，计入用量。只可修改显式指定的 1–5 个文件，不会自动写回主工作区。请在客户端开发面板审阅 Diff 并应用。仅自定义模型会话支持。',
        parameters:{type:'object',properties:{tasks:{type:'array',items:{type:'string'},description:'1–3 个独立任务'},files:{type:'array',items:{type:'string'},description:'1–5 个明确允许修改的相对路径'}},required:['tasks','files']}
      },
      maxCallsPerTurn:1,
      execute:async(args,ctx)=>{
        try{const job=await developmentService.create(ctx.sessionId,args.tasks as string[],args.files as string[],ctx);return {output:JSON.stringify({id:job.id,status:job.status,tasks:job.tasks,conflicts:job.conflicts,files:job.patches.map(p=>p.path)}),isError:job.status!=='ready'}}catch(error){return {output:String(error),isError:true}}
      }
    }
  ])

  const auditLog = new PermissionAuditLog(dataDir)
  const telemetryStore = new TurnTelemetryStore(dataDir)
  const agentLoop = new AgentLoop(
    store,
    providerRegistry,
    toolRegistry,
    contextBuilder,
    emitEvent,
    auditLog,
    telemetryStore
  )
  developmentService.commandExecutor=(command,ctx)=>agentLoop.executeDelegatedCommand(command,ctx)
  const acpManager = new AntigravityAcpManager(
    store,
    emitEvent,
    contextBuilder,
    'antigravity-acp',
    snapshotManager,
    providerRegistry
  )
  const codexAcpManager = new AntigravityAcpManager(
    store,
    emitEvent,
    contextBuilder,
    'codex-acp',
    snapshotManager,
    providerRegistry
  )
  const quotaService = new QuotaService(store, vault, acpManager, codexAcpManager)
  const diagnosticsChecker = new DiagnosticsChecker({
    store,
    vault,
    acpManager,
    codexAcpManager,
    mcpManager,
    appVersion
  })
  const scheduleRunner = new ScheduleRunner({
    store,
    agentLoop,
    acpManager,
    codexAcpManager
  })
  const marketplaceService = new MarketplaceService()
  const previewServer = new WorkspacePreviewServer()

  return { workflowService, browserService, developmentService, previewServer, dataDir, store, vault, providerRegistry, agentLoop, snapshotManager, contextBuilder, commandRunner, mcpManager, acpManager, codexAcpManager, quotaService, toolRegistry, diagnosticsChecker, scheduleRunner, marketplaceService }
}

export type ApplicationServices = ReturnType<typeof createApplicationServices>
