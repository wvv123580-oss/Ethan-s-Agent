import { ipcMain } from 'electron'
import { IPC_CHANNELS } from '../../../shared/ipc-channels'
import type { ProviderInput } from '../../../shared/types/provider'
import { normalizeToGoogleRpcError } from '../../errors/google-error'
import type { IpcContext } from '../context'

export function registerProvidersHandlers(context: Pick<IpcContext, 'store' | 'providerRegistry'>): void {
  const { store, providerRegistry } = context

  // Providers
  ipcMain.handle(IPC_CHANNELS.PROVIDER_LIST, () => store.listProviders())
  ipcMain.handle(IPC_CHANNELS.PROVIDER_SAVE, (_, input: ProviderInput) => {
    return store.saveProvider(input)
  })
  ipcMain.handle(IPC_CHANNELS.PROVIDER_DELETE, (_, providerId: string) => {
    store.deleteProvider(providerId)
  })
  ipcMain.handle(IPC_CHANNELS.PROVIDER_TEST, async (_, providerId: string) => {
    try {
      const { adapter } = providerRegistry.getAdapter(providerId)
      const res = await adapter.testConnection()
      if (!res.ok) {
        return {
          ...res,
          googleError: normalizeToGoogleRpcError(new Error(res.message), 'third-party-api', {
            providerId
          })
        }
      }
      return res
    } catch (err) {
      const gErr = normalizeToGoogleRpcError(err, 'third-party-api', { providerId })
      return {
        ok: false,
        latencyMs: 0,
        message: gErr.message,
        googleError: gErr
      }
    }
  })
  ipcMain.handle(IPC_CHANNELS.PROVIDER_FETCH_MODELS, async (_, providerId: string) => {
    const { adapter, config } = providerRegistry.getAdapter(providerId)
    const models = await adapter.listModels()
    store.saveProvider({ ...config, models })
    return models
  })

}
