import type { VoiceTranscribePayload, VoiceTranscribeResult } from '../../shared/types/voice'
import { createGoogleRpcError, normalizeToGoogleRpcError } from '../errors/google-error'
import type { SecretVault } from '../storage/secret-vault'
import type { AppStore } from '../storage/store'

function mapWhisperLanguage(lang: string): string | undefined {
  if (!lang || lang === 'auto') return undefined
  if (lang.toLowerCase().startsWith('zh')) return 'zh'
  if (lang.toLowerCase().startsWith('en')) return 'en'
  return lang
}

function resolveVoiceEndpoint(
  store: AppStore,
  vault: SecretVault
): { baseUrl: string; apiKey: string | null; requiresKey: boolean } {
  const voice = store.getSettings().voice
  const customUrl = voice.customBaseUrl?.trim()
  if (customUrl) {
    const key = vault.getSecret('voice:apiKey')
    const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?/i.test(customUrl)
    return {
      baseUrl: customUrl.replace(/\/+$/, ''),
      apiKey: key,
      requiresKey: !isLocal
    }
  }

  const providers = store.listProviders()
  const chosen =
    (voice.providerId
      ? providers.find((p) => p.id === voice.providerId && p.enabled)
      : undefined) ??
    providers.find(
      (p) =>
        p.enabled &&
        p.protocol === 'openai-compatible' &&
        (p.hasApiKey || !p.requiresApiKey)
    )

  if (!chosen) {
    return { baseUrl: '', apiKey: null, requiresKey: true }
  }

  return {
    baseUrl: chosen.baseUrl.trim().replace(/\/+$/, ''),
    apiKey: vault.getSecret(`provider:${chosen.id}`),
    requiresKey: chosen.requiresApiKey
  }
}

export async function transcribeAudio(params: {
  store: AppStore
  vault: SecretVault
  payload: VoiceTranscribePayload
  fetchImpl?: typeof fetch
}): Promise<VoiceTranscribeResult> {
  const started = Date.now()
  const rawBase64 = params.payload.audioBase64?.trim()
  if (!rawBase64) {
    return {
      ok: false,
      error: createGoogleRpcError('INVALID_ARGUMENT', '未检测到有效录音内容。', 'system')
    }
  }

  const { baseUrl, apiKey, requiresKey } = resolveVoiceEndpoint(params.store, params.vault)
  if (!baseUrl) {
    return {
      ok: false,
      error: createGoogleRpcError(
        'FAILED_PRECONDITION',
        '请先在「设置 → 语音输入」中绑定模型服务商，或填写语音转写接口地址；也可以切换为「浏览器原生识别」。',
        'system'
      )
    }
  }
  if (requiresKey && !apiKey) {
    return {
      ok: false,
      error: createGoogleRpcError(
        'UNAUTHENTICATED',
        '当前语音接口尚未配置 API 密钥，请前往「设置 → 语音输入」或「自定义模型 API」填写密钥。',
        'third-party-api'
      )
    }
  }

  const voice = params.store.getSettings().voice
  const mimeType = params.payload.mimeType || 'audio/webm'
  const ext = mimeType.includes('mp4')
    ? 'mp4'
    : mimeType.includes('wav')
      ? 'wav'
      : mimeType.includes('ogg')
        ? 'ogg'
        : 'webm'

  const buf = Buffer.from(rawBase64, 'base64')
  const form = new FormData()
  form.append('file', new Blob([buf], { type: mimeType }), `recording.${ext}`)
  form.append('model', voice.model?.trim() || 'whisper-1')
  const lang = mapWhisperLanguage(params.payload.language ?? voice.language)
  if (lang) form.append('language', lang)

  const endpoint = baseUrl.endsWith('/audio/transcriptions')
    ? baseUrl
    : `${baseUrl}/audio/transcriptions`

  const headers: Record<string, string> = {}
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`
  }

  const fetchFn = params.fetchImpl ?? fetch
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 45000)

  try {
    const res = await fetchFn(endpoint, {
      method: 'POST',
      headers,
      body: form,
      signal: controller.signal
    })

    const rawText = await res.text()
    if (!res.ok) {
      let msg = rawText || `HTTP ${res.status}`
      try {
        const parsed = JSON.parse(rawText) as { error?: { message?: string }; message?: string }
        msg = parsed?.error?.message || parsed?.message || msg
      } catch {
        // use raw text
      }
      const err = new Error(msg) as Error & { status?: number }
      err.status = res.status
      return {
        ok: false,
        latencyMs: Date.now() - started,
        error: normalizeToGoogleRpcError(err, 'third-party-api', { endpoint })
      }
    }

    let transcribed = rawText.trim()
    try {
      const parsed = JSON.parse(rawText) as { text?: string }
      if (typeof parsed?.text === 'string') {
        transcribed = parsed.text.trim()
      }
    } catch {
      // plain text response
    }

    return {
      ok: true,
      text: transcribed,
      latencyMs: Date.now() - started
    }
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      error: normalizeToGoogleRpcError(err, 'third-party-api', { endpoint })
    }
  } finally {
    clearTimeout(timer)
  }
}
