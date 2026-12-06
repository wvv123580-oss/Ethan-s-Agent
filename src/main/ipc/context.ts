import type { DevelopmentService } from '../agent/development-service'
import type { BrowserWindow } from 'electron'
import type { AcpEngineType, SessionEngineType } from '../../shared/types/acp'
import type { AntigravityAcpManager } from '../acp/client'
import type { ContextBuilder } from '../agent/context-builder'
import type { AgentLoop } from '../agent/loop'
import type { SnapshotManager } from '../agent/snapshot-manager'
import type { DiagnosticsChecker } from '../diagnostics/checker'
import type { MarketplaceService } from '../marketplace/service'
import type { WorkspacePreviewServer } from '../workspace/preview-server'
import type { McpManager } from '../mcp/manager'
import type { ProviderRegistry } from '../providers/registry'
import type { QuotaService } from '../quota/service'
import type { ScheduleRunner } from '../scheduler/runner'
import type { SecretVault } from '../storage/secret-vault'
import type { AppStore } from '../storage/store'
import type { ToolRegistry } from '../tools/registry'
import type { CommandRunner } from '../tools/shell'

export interface IpcDependencies {
  workflowService?: import('../agent/workflow-service').WorkflowService
  browserService?: import('../tools/web/browser-interaction').LocalBrowserService
  getMainWindow: () => BrowserWindow | null
  dataDir: string
  store: AppStore
  vault: SecretVault
  providerRegistry: ProviderRegistry
  agentLoop: AgentLoop
  snapshotManager: SnapshotManager
  contextBuilder: ContextBuilder
  commandRunner: CommandRunner
  mcpManager: McpManager
  acpManager: AntigravityAcpManager
  codexAcpManager?: AntigravityAcpManager
  quotaService?: QuotaService
  toolRegistry: ToolRegistry
  diagnosticsChecker: DiagnosticsChecker
  scheduleRunner: ScheduleRunner
  developmentService?: DevelopmentService
  marketplaceService?: MarketplaceService
  previewServer?: WorkspacePreviewServer
}

export function createIpcContext(deps: IpcDependencies) {
  const { acpManager, codexAcpManager } = deps
  const getAcpManager = (engineType?: SessionEngineType | AcpEngineType): AntigravityAcpManager => {
    if (engineType === 'codex-acp' && codexAcpManager) {
      return codexAcpManager
    }
    return acpManager
  }

  return { ...deps, getAcpManager }
}

export type IpcContext = ReturnType<typeof createIpcContext>
