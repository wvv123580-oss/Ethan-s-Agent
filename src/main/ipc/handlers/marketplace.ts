import { ipcMain } from 'electron'
import { IPC_CHANNELS } from '../../../shared/ipc-channels'
import { MarketplaceService } from '../../marketplace/service'
import type { IpcContext } from '../context'

export function registerMarketplaceHandlers(
  context: Pick<IpcContext, 'marketplaceService'>
): void {
  const service = context.marketplaceService ?? new MarketplaceService()

  ipcMain.handle(
    IPC_CHANNELS.MARKETPLACE_FETCH_MCPS,
    async (_, options?: { query?: string; forceRefresh?: boolean }) => {
      return service.fetchMcpCatalog(options)
    }
  )

  ipcMain.handle(
    IPC_CHANNELS.MARKETPLACE_FETCH_SKILLS,
    async (_, options?: { query?: string; forceRefresh?: boolean }) => {
      return service.fetchSkillCatalog(options)
    }
  )

  ipcMain.handle(IPC_CHANNELS.MARKETPLACE_FETCH_SKILL_CONTENT, async (_, rawUrl: string) => {
    return service.fetchSkillContent(rawUrl)
  })
}
