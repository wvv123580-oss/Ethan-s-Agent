import fs from 'node:fs'
import { ipcMain, shell } from 'electron'
import { IPC_CHANNELS } from '../../../shared/ipc-channels'
import type { IpcContext } from '../context'

export function registerDiagnosticsHandlers(context: Pick<IpcContext, 'dataDir' | 'diagnosticsChecker'>): void {
  const { dataDir, diagnosticsChecker } = context

  // System Diagnostics
  ipcMain.handle(IPC_CHANNELS.DIAGNOSTICS_RUN, (_, options?: { checkNetwork?: boolean }) =>
    diagnosticsChecker.run(options)
  )
  ipcMain.handle(IPC_CHANNELS.DIAGNOSTICS_OPEN_DATA_DIR, async () => {
    fs.mkdirSync(dataDir, { recursive: true })
    const errMsg = await shell.openPath(dataDir)
    return { ok: !errMsg, path: dataDir }
  })

}
