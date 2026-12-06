import { ipcMain } from 'electron'
import { IPC_CHANNELS } from '../../../shared/ipc-channels'
import type { VoiceTranscribePayload } from '../../../shared/types/voice'
import { transcribeAudio } from '../../voice/transcriber'
import type { IpcContext } from '../context'

export function registerVoiceHandlers(context: Pick<IpcContext, 'store' | 'vault'>): void {
  const { store, vault } = context

  // Voice Input
  ipcMain.handle(IPC_CHANNELS.VOICE_TRANSCRIBE, (_, payload: VoiceTranscribePayload) =>
    transcribeAudio({ store, vault, payload })
  )
  ipcMain.handle(IPC_CHANNELS.VOICE_SAVE_KEY, (_, apiKey: string) =>
    store.saveVoiceApiKey(apiKey)
  )

}
