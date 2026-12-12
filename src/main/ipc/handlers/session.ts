import fs from 'node:fs'
import { dialog, ipcMain } from 'electron'
import { IPC_CHANNELS } from '../../../shared/ipc-channels'
import type { SessionEngineType, ThinkingLevel } from '../../../shared/types/acp'
import type { PermissionMode } from '../../../shared/types/agent'
import { normalizeToGoogleRpcError } from '../../errors/google-error'
import type { IpcContext } from '../context'

export function registerSessionHandlers(context: Pick<IpcContext, 'getMainWindow' | 'store' | 'agentLoop' | 'acpManager' | 'codexAcpManager' | 'developmentService' | 'workflowService' | 'browserService'>): void {
  const { getMainWindow, store, agentLoop, acpManager, codexAcpManager } = context

  // Sessions
  ipcMain.handle(IPC_CHANNELS.SESSION_INSPECT, (_, sessionId: string) => store.inspectSession(sessionId))
  ipcMain.handle(IPC_CHANNELS.SESSION_LIST, (_, workspaceId?: string) => {
    return store.listSessions(workspaceId)
  })
  ipcMain.handle(IPC_CHANNELS.SESSION_GET, (_, sessionId: string) => {
    return store.getSession(sessionId)
  })
  ipcMain.handle(
    IPC_CHANNELS.SESSION_CREATE,
    (
      _,
      input: {
        workspaceId: string
        title?: string
        engineType?: SessionEngineType
        providerId?: string
        modelId?: string
        thinkingLevel?: ThinkingLevel
        permissionMode?: PermissionMode
        agentPresetId?: string
      }
    ) => store.createSession(input)
  )
  ipcMain.handle(
    IPC_CHANNELS.SESSION_UPDATE,
    (
      _,
      sessionId: string,
      patch: Partial<{
        workspaceId: string
        title: string
        pinned: boolean
        agentPresetId: string
        providerId: string
        modelId: string
        thinkingLevel: ThinkingLevel
        permissionMode: PermissionMode
      }>
    ) => {
      const prev = store.getSession(sessionId)
      const nextPatch =
        patch.title !== undefined && patch.title.trim().length > 0
          ? { ...patch, titleLockedByUser: true }
          : patch
      const updated = store.updateSession(sessionId, nextPatch)
      if (
        prev &&
        ((patch.workspaceId !== undefined && prev.workspaceId !== patch.workspaceId) ||
          (patch.agentPresetId !== undefined && prev.agentPresetId !== patch.agentPresetId))
      ) {
        acpManager.invalidateSession(sessionId)
        codexAcpManager?.invalidateSession(sessionId)
      }
      return updated
    }
  )
  ipcMain.handle(
    IPC_CHANNELS.SESSION_SET_ENGINE,
    (_, sessionId: string, engineType: SessionEngineType) => {
      try {
        const session = store.setSessionEngine(sessionId, engineType)
        return { ok: true, session }
      } catch (err) {
        return { ok: false, error: normalizeToGoogleRpcError(err, 'system') }
      }
    }
  )
  ipcMain.handle(IPC_CHANNELS.SESSION_DELETE, async (_, sessionId: string) => {
    context.developmentService?.cancelSession(sessionId)
    context.browserService?.close(sessionId)
    agentLoop.abortSession(sessionId)
    acpManager.abortSession(sessionId)
    codexAcpManager?.abortSession(sessionId)
    agentLoop.purgeSessionState(sessionId)
    await context.workflowService?.purgeSession(sessionId).catch(() => {})
    await context.developmentService?.purgeSession(sessionId).catch(() => {})
    store.deleteSession(sessionId)
  })
  ipcMain.handle(
    IPC_CHANNELS.SESSION_FORK,
    (_, sessionId: string, upToMessageId?: string) => {
      return store.forkSession(sessionId, upToMessageId)
    }
  )
  ipcMain.handle(IPC_CHANNELS.SESSION_EXPORT_MD, async (_, sessionId: string) => {
    const detail = store.getSession(sessionId)
    if (!detail) return { ok: false }
    const win = getMainWindow()
    const safeName = detail.title.replace(/[<>:"/\\|?*]+/g, '_').slice(0, 48) || 'session'
    const saveOpts: Electron.SaveDialogOptions = {
      title: '导出会话为 Markdown',
      defaultPath: `${safeName}.md`,
      filters: [{ name: 'Markdown', extensions: ['md'] }]
    }
    const res = win
      ? await dialog.showSaveDialog(win, saveOpts)
      : await dialog.showSaveDialog(saveOpts)
    if (res.canceled || !res.filePath) return { ok: false }
    const md = store.exportSessionToMarkdown(sessionId)
    fs.writeFileSync(res.filePath, md, 'utf8')
    return { ok: true, filePath: res.filePath }
  })
  ipcMain.handle(IPC_CHANNELS.SESSION_SEARCH, (_, query: string, limit?: number) => {
    return store.searchSessionMessages(query, limit)
  })

}
