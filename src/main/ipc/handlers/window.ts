import { app, ipcMain } from 'electron'
import { IPC_CHANNELS } from '../../../shared/ipc-channels'
import { checkLatestGithubRelease } from '../../app/update-checker'
import type { IpcContext } from '../context'

export function registerWindowHandlers(context: Pick<IpcContext, 'getMainWindow'>): void {
  const { getMainWindow } = context

  // Window controls
  ipcMain.handle(IPC_CHANNELS.WINDOW_MINIMIZE, () => {
    getMainWindow()?.minimize()
  })
  ipcMain.handle(IPC_CHANNELS.WINDOW_MAXIMIZE_TOGGLE, () => {
    const win = getMainWindow()
    if (!win) return false
    if (win.isMaximized()) {
      win.unmaximize()
      return false
    }
    win.maximize()
    return true
  })
  ipcMain.handle(IPC_CHANNELS.WINDOW_CLOSE, () => {
    getMainWindow()?.close()
  })
  ipcMain.handle(IPC_CHANNELS.WINDOW_IS_MAXIMIZED, () => {
    return getMainWindow()?.isMaximized() ?? false
  })
  ipcMain.handle(IPC_CHANNELS.APP_CHECK_UPDATE, (_, force?: boolean) => {
    return checkLatestGithubRelease(app?.getVersion?.() || '2.2.0', Boolean(force))
  })

}
