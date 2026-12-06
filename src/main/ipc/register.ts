import { createIpcContext, type IpcDependencies } from './context'
import { registerWindowHandlers } from './handlers/window'
import { registerWorkspaceHandlers } from './handlers/workspace'
import { registerSessionHandlers } from './handlers/session'
import { registerChatHandlers } from './handlers/chat'
import { registerProvidersHandlers } from './handlers/providers'
import { registerExecutionHandlers } from './handlers/execution'
import { registerSettingsHandlers } from './handlers/settings'
import { registerMcpHandlers } from './handlers/mcp'
import { registerAcpHandlers } from './handlers/acp'
import { registerKnowledgeHandlers } from './handlers/knowledge'
import { registerDiagnosticsHandlers } from './handlers/diagnostics'
import { registerAgentsHandlers } from './handlers/agents'
import { registerVoiceHandlers } from './handlers/voice'
import { registerUsageHandlers } from './handlers/usage'
import { registerSchedulesHandlers } from './handlers/schedules'
import { registerPromptHandlers } from './handlers/prompt'
import { registerToolsHandlers } from './handlers/tools'
import { registerMarketplaceHandlers } from './handlers/marketplace'
import { registerDevelopmentHandlers } from './handlers/development'

/** Registers each domain once; handlers own IPC translation, services own execution. */
export function registerIpcHandlers(deps: IpcDependencies): void {
  const context = createIpcContext(deps)
  registerWindowHandlers(context)
  registerWorkspaceHandlers(context)
  registerSessionHandlers(context)
  registerChatHandlers(context)
  registerProvidersHandlers(context)
  registerExecutionHandlers(context)
  registerSettingsHandlers(context)
  registerMcpHandlers(context)
  registerAcpHandlers(context)
  registerKnowledgeHandlers(context)
  registerDiagnosticsHandlers(context)
  registerAgentsHandlers(context)
  registerVoiceHandlers(context)
  registerUsageHandlers(context)
  registerSchedulesHandlers(context)
  registerPromptHandlers(context)
  registerToolsHandlers(context)
  registerMarketplaceHandlers(context)
  registerDevelopmentHandlers(context)
}
