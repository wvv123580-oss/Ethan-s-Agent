import { ipcMain } from 'electron'
import { IPC_CHANNELS } from '../../../shared/ipc-channels'
import type { IpcContext } from '../context'

export function registerUsageHandlers(context: Pick<IpcContext, 'store' | 'quotaService'>): void {
  const { store, quotaService } = context

  // Token Usage Analytics & Dual-Mode Quota
  ipcMain.handle(IPC_CHANNELS.USAGE_ANALYTICS, (_, days?: number) =>
    store.getUsageAnalytics(days ?? 7)
  )
  ipcMain.handle(IPC_CHANNELS.USAGE_CLEAR, () => store.clearUsageRecords())
  ipcMain.handle(IPC_CHANNELS.USAGE_QUOTA, (_, forceRefresh?: boolean) => {
    if (!quotaService) {
      return {
        antigravity: {
          protocolSupportsAccountQuota: false,
          gemini: { fiveHour: { turns: 0, tokens: 0, windowHours: 5 }, weekly: { turns: 0, tokens: 0, windowHours: 168 } },
          claude: { fiveHour: { turns: 0, tokens: 0, windowHours: 5 }, weekly: { turns: 0, tokens: 0, windowHours: 168 } },
          other: { fiveHour: { turns: 0, tokens: 0, windowHours: 5 }, weekly: { turns: 0, tokens: 0, windowHours: 168 } }
        },
        providers: [],
        updatedAt: Date.now()
      }
    }
    return quotaService.getQuotaSnapshot(Boolean(forceRefresh))
  })

}
