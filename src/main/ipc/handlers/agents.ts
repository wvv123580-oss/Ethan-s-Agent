import { ipcMain } from 'electron'
import { IPC_CHANNELS } from '../../../shared/ipc-channels'
import type { AgentPresetInput } from '../../../shared/types/agent-preset'
import type { IpcContext } from '../context'

export function registerAgentsHandlers(context: Pick<IpcContext, 'store'>): void {
  const { store } = context

  // Agent Presets
  ipcMain.handle(IPC_CHANNELS.AGENT_LIST, () => store.listAgentPresets())
  ipcMain.handle(IPC_CHANNELS.AGENT_SAVE, (_, input: AgentPresetInput) =>
    store.saveAgentPreset(input)
  )
  ipcMain.handle(IPC_CHANNELS.AGENT_DELETE, (_, id: string) => store.deleteAgentPreset(id))
  ipcMain.handle(IPC_CHANNELS.AGENT_RESET, () => store.resetBuiltinAgentPresets())

}
