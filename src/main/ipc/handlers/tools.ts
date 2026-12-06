import { ipcMain } from 'electron'
import { IPC_CHANNELS } from '../../../shared/ipc-channels'
import type { IpcContext } from '../context'

export function registerToolsHandlers(context: Pick<IpcContext, 'toolRegistry'>): void {
  const { toolRegistry } = context

  // Tool Registry Inventory
  ipcMain.handle(IPC_CHANNELS.TOOL_LIST, () => toolRegistry.listDefinitions())}
