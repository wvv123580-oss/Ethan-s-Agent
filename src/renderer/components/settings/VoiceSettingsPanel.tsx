import { useShallow } from 'zustand/react/shallow'
import React, { useEffect, useState } from 'react'
import { Check, Microphone, Stop } from '@phosphor-icons/react'
import type { VoiceInputMode } from '../../../shared/types/voice'
import { useAppStore } from '../../stores/appStore'
import { GoogleErrorCard } from '../chat/GoogleErrorCard'
import { CustomSelect } from '../ui/CustomSelect'

export const VoiceSettingsPanel: React.FC = () => {
  const { settings, providers, updateSettings, saveVoiceKey } = useAppStore(useShallow((state) => ({
    settings: state.settings,
    providers: state.providers,
    updateSettings: state.updateSettings,
    saveVoiceKey: state.saveVoiceKey
  })))

  const voice = settings?.voice
  const [mode, setMode] = useState<VoiceInputMode>(voice?.mode ?? 'api')
  const [language, setLanguage] = useState<'auto' | 'zh-CN' | 'en-US'>(voice?.language ?? 'auto')
  const [providerId, setProviderId] = useState(voice?.providerId ?? '')
  const [customBaseUrl, setCustomBaseUrl] = useState(voice?.customBaseUrl ?? '')
  const [model, setModel] = useState(voice?.model ?? 'whisper-1')
  const [autoSend, setAutoSend] = useState(voice?.autoSend ?? false)
  const [apiKeyInput, setApiKeyInput] = useState('')
  const [savedNotice, setSavedNotice] = useState(false)

  const [testingMic, setTestingMic] = useState(false)
  const [testResult, setTestResult] = useState<{
    ok: boolean
    text: string
    error?: Awaited<ReturnType<typeof window.api.voice.transcribe>>['error']
  } | null>(null)

  useEffect(() => {
    if (!voice) return
    setMode(voice.mode)
    setLanguage(voice.language)
    setProviderId(voice.providerId ?? '')
    setCustomBaseUrl(voice.customBaseUrl ?? '')
    setModel(voice.model || 'whisper-1')
    setAutoSend(voice.autoSend)
  }, [voice])

  const compatibleProviders = providers.filter(
    (p) => p.enabled && p.protocol === 'openai-compatible'
  )

  const handleSave = async (): Promise<void> => {
    await updateSettings({
      voice: {
        mode,
        language,
        providerId: providerId || undefined,
        customBaseUrl: customBaseUrl.trim() || undefined,
        model: model.trim() || 'whisper-1',
        autoSend,
        hasCustomApiKey: voice?.hasCustomApiKey
      }
    })
    if (apiKeyInput.trim()) {
      await saveVoiceKey(apiKeyInput.trim())
      setApiKeyInput('')
    }
    setSavedNotice(true)
    setTimeout(() => setSavedNotice(false), 2000)
  }

  const handleMicTest = async (): Promise<void> => {
    if (testingMic) return
    setTestResult(null)
    setTestingMic(true)
    let stream: MediaStream | null = null
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      const recorder = new MediaRecorder(stream)
      const chunks: BlobPart[] = []
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data)
      }
      await new Promise<void>((resolve) => {
        recorder.onstop = () => resolve()
        recorder.start()
        setTimeout(() => {
          if (recorder.state !== 'inactive') recorder.stop()
        }, 2500)
      })
      stream.getTracks().forEach((t) => t.stop())
      stream = null

      if (mode === 'browser') {
        setTestResult({
          ok: true,
          text: '麦克风权限与录音采集正常，可在聊天框点击麦克风进行浏览器实时识别。'
        })
        return
      }

      const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' })
      const base64 = await new Promise<string>((resolve) => {
        const reader = new FileReader()
        reader.onload = () => {
          const s = String(reader.result || '')
          resolve(s.includes(',') ? s.slice(s.indexOf(',') + 1) : s)
        }
        reader.readAsDataURL(blob)
      })
      await handleSave()
      const res = await window.api.voice.transcribe({
        audioBase64: base64,
        mimeType: blob.type,
        language
      })
      if (res.ok) {
        setTestResult({
          ok: true,
          text: res.text ? `识别成功：「${res.text}」` : '接口连通正常（未检测到人声）'
        })
      } else {
        setTestResult({
          ok: false,
          text: res.error?.message || '转写测试失败',
          error: res.error
        })
      }
    } catch (err) {
      setTestResult({
        ok: false,
        text:
          err instanceof Error
            ? `无法访问麦克风：${err.message}`
            : '无法访问麦克风，请检查系统录音权限。'
      })
    } finally {
      if (stream) {
        stream.getTracks().forEach((t) => t.stop())
      }
      setTestingMic(false)
    }
  }

  return (
    <div className="max-w-2xl space-y-5 text-xs">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold" style={{ color: 'var(--lg-text-primary)' }}>
            语音输入
          </h2>
          <p className="mt-1" style={{ color: 'var(--lg-text-muted)' }}>
            点击对话框底部的麦克风即可说话转文字；支持复用已配置的模型服务商或本地转写服务。
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleSave()}
          className="ea-focus lg-blue-btn h-8 px-4 rounded-lg font-medium flex items-center gap-1.5 cursor-pointer"
        >
          {savedNotice ? (
            <>
              <Check size={13} weight="bold" aria-hidden="true" />
              <span>已保存</span>
            </>
          ) : (
            <span>保存设置</span>
          )}
        </button>
      </div>

      <div className="lg-surface-card rounded-xl p-4 space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <div className="font-medium" style={{ color: 'var(--lg-text-primary)' }}>
              识别模式
            </div>
            <div className="mt-0.5" style={{ color: 'var(--lg-text-muted)' }}>
              接口转写准确率更高；浏览器原生识别无需填写接口密钥
            </div>
          </div>
          <CustomSelect
            value={mode}
            onChange={(v) => setMode(v as VoiceInputMode)}
            className="min-w-[180px]"
            options={[
              { value: 'api', label: '接口精准转写（推荐）' },
              { value: 'browser', label: '浏览器原生识别（免配置）' }
            ]}
          />
        </div>

        <div
          className="pt-3 border-t flex items-center justify-between gap-4"
          style={{ borderColor: 'var(--lg-border-hairline)' }}
        >
          <div>
            <div className="font-medium" style={{ color: 'var(--lg-text-primary)' }}>
              识别语言
            </div>
            <div className="mt-0.5" style={{ color: 'var(--lg-text-muted)' }}>
              指定常用语种可提升专业词汇与中英混读准确度
            </div>
          </div>
          <CustomSelect
            value={language}
            onChange={(v) => setLanguage(v as 'auto' | 'zh-CN' | 'en-US')}
            className="min-w-[132px]"
            options={[
              { value: 'auto', label: '自动识别' },
              { value: 'zh-CN', label: '简体中文' },
              { value: 'en-US', label: 'English' }
            ]}
          />
        </div>

        <div
          className="pt-3 border-t flex items-center justify-between gap-4"
          style={{ borderColor: 'var(--lg-border-hairline)' }}
        >
          <div>
            <div className="font-medium" style={{ color: 'var(--lg-text-primary)' }}>
              转写完成后自动发送
            </div>
            <div className="mt-0.5" style={{ color: 'var(--lg-text-muted)' }}>
              关闭时仅填入输入框，方便先检查或补充文字后再发送
            </div>
          </div>
          <button
            type="button"
            onClick={() => setAutoSend(!autoSend)}
            className="ea-focus lg-interactive h-8 px-3 rounded-lg border cursor-pointer font-medium"
            style={{
              background: autoSend ? 'var(--lg-blue-soft)' : '#FFFFFF',
              borderColor: autoSend ? 'var(--lg-border-blue)' : 'var(--lg-border-hairline)',
              color: autoSend ? 'var(--lg-blue)' : 'var(--lg-text-secondary)'
            }}
          >
            {autoSend ? '已开启' : '仅填入输入框'}
          </button>
        </div>
      </div>

      {mode === 'api' && (
        <div className="lg-surface-card rounded-xl p-4 space-y-3.5">
          <div className="font-semibold" style={{ color: 'var(--lg-text-primary)' }}>
            语音转写服务配置（兼容标准音频转写接口）
          </div>

          <div>
            <label className="block font-medium mb-1" style={{ color: 'var(--lg-text-secondary)' }}>
              直接复用已配置的服务商（留空自定义地址时生效）
            </label>
            <CustomSelect
              value={providerId}
              onChange={setProviderId}
              className="w-full h-9"
              options={[
                { value: '', label: '自动选用已填密钥的兼容服务商' },
                ...compatibleProviders.map((p) => ({
                  value: p.id,
                  label: `${p.name} ${p.hasApiKey ? '（已填密钥）' : p.requiresApiKey ? '（未填密钥）' : '（免密钥）'}`
                }))
              ]}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium mb-1" style={{ color: 'var(--lg-text-secondary)' }}>
                或填写独立接口地址（可选）
              </label>
              <input
                type="text"
                value={customBaseUrl}
                onChange={(e) => setCustomBaseUrl(e.target.value)}
                placeholder="例如：https://api.openai.com/v1"
                className="ea-focus ea-mono w-full h-9 px-3 rounded-lg border bg-white"
                style={{ borderColor: 'var(--lg-border-hairline)', color: 'var(--lg-text-primary)' }}
              />
            </div>

            <div>
              <label className="block font-medium mb-1" style={{ color: 'var(--lg-text-secondary)' }}>
                转写模型名称
              </label>
              <input
                type="text"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="whisper-1 / gpt-4o-mini-transcribe"
                className="ea-focus ea-mono w-full h-9 px-3 rounded-lg border bg-white"
                style={{ borderColor: 'var(--lg-border-hairline)', color: 'var(--lg-text-primary)' }}
              />
            </div>
          </div>

          {customBaseUrl.trim() && (
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="font-medium" style={{ color: 'var(--lg-text-secondary)' }}>
                  独立语音接口密钥
                </label>
                <span style={{ color: voice?.hasCustomApiKey ? 'var(--lg-blue)' : 'var(--lg-text-muted)' }}>
                  {voice?.hasCustomApiKey ? '已加密保存' : '本地服务可留空'}
                </span>
              </div>
              <input
                type="password"
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder={voice?.hasCustomApiKey ? '••••••••（输入新密钥以替换）' : '粘贴独立语音 API 密钥...'}
                className="ea-focus ea-mono w-full h-9 px-3 rounded-lg border bg-white"
                style={{ borderColor: 'var(--lg-border-hairline)', color: 'var(--lg-text-primary)' }}
              />
            </div>
          )}
        </div>
      )}

      {/* Mic Test Card */}
      <div className="lg-surface-card rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="font-medium" style={{ color: 'var(--lg-text-primary)' }}>
              麦克风与识别联调测试
            </div>
            <div className="mt-0.5" style={{ color: 'var(--lg-text-muted)' }}>
              点击按钮后请对着麦克风说一句简短测试语（录音 2.5 秒自动结束）
            </div>
          </div>
          <button
            type="button"
            disabled={testingMic}
            onClick={() => void handleMicTest()}
            className="ea-focus lg-interactive h-8 px-3.5 rounded-lg border font-medium flex items-center gap-1.5 cursor-pointer bg-white hover:bg-zinc-50 shrink-0"
            style={{
              borderColor: testingMic ? 'var(--lg-border-blue)' : 'var(--lg-border-hairline)',
              color: testingMic ? 'var(--lg-blue)' : 'var(--lg-text-primary)'
            }}
          >
            {testingMic ? (
              <>
                <Stop size={13} weight="fill" aria-hidden="true" />
                <span>录音测试中...</span>
              </>
            ) : (
              <>
                <Microphone size={13} aria-hidden="true" />
                <span>测试录音</span>
              </>
            )}
          </button>
        </div>

        {testResult &&
          (testResult.ok ? (
            <div
              className="lg-toast-enter px-3 py-2 rounded-lg"
              style={{ background: 'var(--lg-blue-soft)', color: 'var(--lg-blue)' }}
            >
              {testResult.text}
            </div>
          ) : testResult.error ? (
            <GoogleErrorCard error={testResult.error} compact />
          ) : (
            <div
              className="lg-toast-enter px-3 py-2 rounded-lg"
              style={{ background: 'var(--lg-danger-soft)', color: 'var(--lg-danger)' }}
            >
              {testResult.text}
            </div>
          ))}
      </div>
    </div>
  )
}
