import type { GoogleRpcError } from './errors'

export type VoiceInputMode = 'api' | 'browser'

export interface VoiceSettings {
  mode: VoiceInputMode
  language: 'auto' | 'zh-CN' | 'en-US'
  providerId?: string
  customBaseUrl?: string
  model: string
  autoSend: boolean
  hasCustomApiKey?: boolean
}

export interface VoiceTranscribePayload {
  audioBase64: string
  mimeType: string
  language?: string
}

export interface VoiceTranscribeResult {
  ok: boolean
  text?: string
  latencyMs?: number
  error?: GoogleRpcError
}
