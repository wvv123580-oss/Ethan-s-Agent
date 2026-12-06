import { spawn } from 'node:child_process'
import { dialog, ipcMain, shell } from 'electron'
import { IPC_CHANNELS } from '../../../shared/ipc-channels'
import type { AcpEngineType } from '../../../shared/types/acp'
import { installOfficialAgyCli, installOfficialCodexAcpCli } from '../../acp/discovery'
import type { IpcContext } from '../context'

export function registerAcpHandlers(context: Pick<IpcContext, 'getMainWindow' | 'store' | 'acpManager' | 'getAcpManager'>): void {
  const { getMainWindow, store, acpManager, getAcpManager } = context

  ipcMain.handle(IPC_CHANNELS.ACP_SESSION_COMMANDS, (_, sessionId: string) => {
    const engine = store.getSession(sessionId)?.engineType
    if (engine !== 'codex-acp' && engine !== 'antigravity-acp') return []
    return getAcpManager(engine).getSessionCommands(sessionId)
  })

  // ACP Engines (Google Antigravity ACP & Codex ACP)
  ipcMain.handle(IPC_CHANNELS.ACP_STATUS, (_, engineType?: AcpEngineType) =>
    getAcpManager(engineType).getState()
  )
  ipcMain.handle(IPC_CHANNELS.ACP_CHECK, (_, engineType?: AcpEngineType) =>
    getAcpManager(engineType).checkCli()
  )
  ipcMain.handle(
    IPC_CHANNELS.ACP_CONNECT,
    (_, workspaceId?: string, engineType?: AcpEngineType) => {
      const ws = workspaceId ? store.getWorkspace(workspaceId) : undefined
      return getAcpManager(engineType).connect(ws?.rootPath ?? null)
    }
  )
  ipcMain.handle(IPC_CHANNELS.ACP_DISCONNECT, (_, engineType?: AcpEngineType) =>
    getAcpManager(engineType).disconnect()
  )
  ipcMain.handle(
    IPC_CHANNELS.ACP_SET_CONFIG_OPTION,
    (_, sessionId: string, configId: string, value: string, engineType?: AcpEngineType) => {
      const sess = store.getSession(sessionId)
      const resolvedEngine =
        engineType ?? (sess?.engineType === 'codex-acp' ? 'codex-acp' : 'antigravity-acp')
      return getAcpManager(resolvedEngine).setConfigOption(sessionId, configId, value)
    }
  )
  ipcMain.handle(IPC_CHANNELS.ACP_PICK_BINARY, async (_, engineType?: AcpEngineType) => {
    const win = getMainWindow()
    const opts: Electron.OpenDialogOptions = {
      title:
        engineType === 'codex-acp'
          ? '选择 Codex ACP (codex-acp) 可执行文件'
          : '选择 Google Antigravity CLI (agy) 可执行文件',
      properties: ['openFile']
    }
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    return res.canceled ? null : (res.filePaths[0] ?? null)
  })
  ipcMain.handle(IPC_CHANNELS.ACP_LAUNCH_DESKTOP, async () => {
    const state = acpManager.getState()
    const exe = state.discovery?.desktop.executablePath
    if (!exe) {
      return { ok: false, error: '未检测到 Google Antigravity Desktop 安装路径' }
    }
    const errMsg = await shell.openPath(exe)
    return errMsg ? { ok: false, error: errMsg } : { ok: true }
  })
  ipcMain.handle(IPC_CHANNELS.ACP_INSTALL_CLI, async (_, engineType?: AcpEngineType) => {
    const mgr = getAcpManager(engineType)
    const res =
      engineType === 'codex-acp' ? await installOfficialCodexAcpCli() : await installOfficialAgyCli()
    const state = await mgr.checkCli()
    return { ok: res.ok && state.cliDetected, output: res.output, state }
  })
  ipcMain.handle(IPC_CHANNELS.ACP_OPEN_USAGE_TERMINAL, async (_, engineType?: AcpEngineType) => {
    try {
      const mgr = getAcpManager(engineType)
      const state = mgr.getState()
      const bin =
        engineType === 'codex-acp'
          ? 'codex'
          : state.discovery?.resolvedAcpCommand || state.command || 'agy'
      if (process.platform === 'win32') {
        const child = spawn(
          'cmd.exe',
          ['/c', 'start', '""', 'powershell.exe', '-NoExit', '-Command', `& '${bin.replace(/'/g, "''")}'`],
          { detached: true, stdio: 'ignore', windowsHide: false }
        )
        child.unref()
      } else if (process.platform === 'darwin') {
        const child = spawn('open', ['-a', 'Terminal', bin], { detached: true, stdio: 'ignore' })
        child.unref()
      } else {
        const child = spawn('x-terminal-emulator', ['-e', bin], { detached: true, stdio: 'ignore' })
        child.unref()
      }
      return { ok: true }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  })

}
