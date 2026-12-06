import { ipcMain } from 'electron'
import { IPC_CHANNELS } from '../../../shared/ipc-channels'
import type { McpServerConfig } from '../../../shared/types/mcp'
import type { IpcContext } from '../context'

export function registerMcpHandlers(context: Pick<IpcContext, 'mcpManager'>): void {
  const { mcpManager } = context

  // MCP Servers
  ipcMain.handle(IPC_CHANNELS.MCP_LIST, () => mcpManager.listStates())
  ipcMain.handle(IPC_CHANNELS.MCP_SAVE, (_, config: McpServerConfig) =>
    mcpManager.saveServer(config)
  )
  ipcMain.handle(IPC_CHANNELS.MCP_DELETE, (_, serverId: string) =>
    mcpManager.deleteServer(serverId)
  )
  ipcMain.handle(IPC_CHANNELS.MCP_CONNECT, (_, serverId: string) =>
    mcpManager.connectServer(serverId)
  )
  ipcMain.handle(IPC_CHANNELS.MCP_DISCONNECT, (_, serverId: string) =>
    mcpManager.disconnectServer(serverId)
  )

}
