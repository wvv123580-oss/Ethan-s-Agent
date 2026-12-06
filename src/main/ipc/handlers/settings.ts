import { ipcMain } from 'electron'
import { IPC_CHANNELS } from '../../../shared/ipc-channels'
import type { AppSettings } from '../../../shared/types/workspace'
import type { IpcContext } from '../context'

export function registerSettingsHandlers(context: Pick<IpcContext, 'store'>): void {
  const { store } = context

  // Settings
  ipcMain.handle(IPC_CHANNELS.SETTINGS_GET, () => store.getSettings())
  ipcMain.handle(IPC_CHANNELS.SETTINGS_UPDATE, (_, patch: Partial<AppSettings>) => {
    return store.updateSettings(patch)
  })
  ipcMain.handle(IPC_CHANNELS.SETTINGS_SAVE_SEARCH_KEY, (_, engineId: string, apiKey: string) => {
    return store.saveSearchKey(engineId, apiKey)
  })
  ipcMain.handle(IPC_CHANNELS.SETTINGS_TOGGLE_SKILL, (_, skillId: string, enabled: boolean) => {
    store.setSkillEnabled(skillId, enabled)
  })

}
