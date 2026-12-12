import React, { useMemo, useRef, useState } from 'react'
import { CheckCircle, MagicWand, Play, Stop, WarningCircle } from '@phosphor-icons/react'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '../../stores/appStore'
import { CustomSelect } from '../ui/CustomSelect'

interface PromptEnhancerSettingsPanelProps {
  onConfigureDeepSeek: () => void
}

export const PromptEnhancerSettingsPanel: React.FC<PromptEnhancerSettingsPanelProps> = ({
  onConfigureDeepSeek
}) => {
  const { providers, settings, updateSettings } = useAppStore(
    useShallow((s) => ({
      providers: s.providers,
      settings: s.settings,
      updateSettings: s.updateSettings
    }))
  )

  const [sampleInput, setSampleInput] = useState('帮我把这个登录页面改好看点，加个深色模式')
  const [testing, setTesting] = useState(false)
  const testRequestIdRef = useRef<string | null>(null)
  const [testOutput, setTestOutput] = useState<{
    text: string
    mode: 'ai' | 'local'
    modelLabel?: string
    latencyMs?: number
    streaming?: boolean
  } | null>(null)

  const cfg = settings?.promptEnhancer
  const style = cfg?.style ?? 'balanced'

  const effectiveStatus = useMemo(() => {
    const isReady = (p: (typeof providers)[number] | undefined): p is (typeof providers)[number] =>
      Boolean(p && p.enabled && (p.hasApiKey || !p.requiresApiKey))
    const configured = cfg?.providerId ? providers.find((p) => p.id === cfg.providerId) : undefined
    const deepseek = providers.find((p) => p.id === 'deepseek')
    const chosen =
      (isReady(configured) ? configured : undefined) ??
      (isReady(deepseek) ? deepseek : undefined) ??
      providers.find((p) => isReady(p) && p.models.some((m) => m.enabled))

    if (!chosen) {
      return { ready: false, label: '未检测到可用 API 密钥，当前将使用本地结构化模板兜底' }
    }
    const modelId =
      (cfg?.providerId === chosen.id && cfg.modelId?.trim()) ||
      (chosen.id === 'deepseek'
        ? chosen.models.find((m) => m.enabled && /chat/i.test(m.id))?.id ||
          chosen.models.find((m) => m.enabled)?.id ||
          'deepseek-chat'
        : chosen.models.find((m) => m.enabled)?.id || chosen.models[0]?.id || '默认模型')
    return { ready: true, label: `当前生效：${chosen.name} · ${modelId}` }
  }, [providers, cfg])

  const patchEnhancer = (patch: Partial<NonNullable<typeof cfg>>): void => {
    void updateSettings({
      promptEnhancer: {
        ...cfg,
        ...patch
      }
    })
  }

  const cancelLiveTest = (): void => {
    if (testRequestIdRef.current) {
      void window.api.chat.cancelEnhancePrompt(testRequestIdRef.current)
    }
  }

  const runLiveTest = async (): Promise<void> => {
    const clean = sampleInput.trim()
    if (!clean || testing) return
    const requestId = `test_enh_${Date.now()}`
    testRequestIdRef.current = requestId
    setTesting(true)
    const started = performance.now()
    let acc = ''
    setTestOutput({ text: '', mode: 'ai', streaming: true })

    const unsubscribe = window.api.chat.onEnhancePromptStream?.((ev) => {
      if (ev.requestId !== requestId) return
      if (ev.delta) {
        acc += ev.delta
        setTestOutput({
          text: acc,
          mode: ev.mode ?? 'ai',
          modelLabel: ev.modelLabel,
          streaming: true
        })
      }
    })

    try {
      const res = await window.api.chat.enhancePrompt(clean, undefined, requestId)
      const latencyMs = Math.round(performance.now() - started)
      if (res?.aborted) {
        setTestOutput((prev) =>
          prev?.text
            ? { ...prev, streaming: false, latencyMs }
            : null
        )
        return
      }
      if (res?.ok && (res.text || acc)) {
        setTestOutput({
          text: res.text || acc,
          mode: res.mode,
          modelLabel: res.modelLabel,
          latencyMs,
          streaming: false
        })
      }
    } finally {
      unsubscribe?.()
      testRequestIdRef.current = null
      setTesting(false)
    }
  }

  return (
    <div className="max-w-2xl space-y-5 text-xs">
      <div className="space-y-1.5">
        <h2
          className="text-base font-semibold"
          style={{ color: 'var(--lg-text-primary)', marginBottom: 0 }}
        >
          提示词优化（推荐接入 DeepSeek）
        </h2>
        <p className="leading-relaxed" style={{ color: 'var(--lg-text-muted)' }}>
          点击输入框右下角魔法棒时，独立调用你配置的高性价比快速模型润色提示词；即使当前会话在 Google 反重力 / Codex ACP 模式下同样可用。
        </p>
      </div>

      {/* Live Ready Status Banner */}
      <div
        className="rounded-xl border px-4 py-3.5 flex flex-wrap items-center justify-between gap-3"
        style={{
          background: effectiveStatus.ready ? 'var(--lg-blue-soft)' : 'var(--lg-content-subtle)',
          borderColor: effectiveStatus.ready ? 'var(--lg-border-blue)' : 'var(--lg-border-hairline)'
        }}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {effectiveStatus.ready ? (
            <CheckCircle size={15} weight="fill" style={{ color: 'var(--lg-blue)' }} className="shrink-0" />
          ) : (
            <WarningCircle size={15} style={{ color: 'var(--lg-warning)' }} className="shrink-0" />
          )}
          <span className="font-medium truncate" style={{ color: 'var(--lg-text-primary)' }}>
            {effectiveStatus.label}
          </span>
        </div>
        <button
          type="button"
          onClick={onConfigureDeepSeek}
          className="ea-focus lg-blue-btn h-8 px-3.5 rounded-lg text-xs font-medium cursor-pointer shrink-0"
        >
          配置 DeepSeek API Key
        </button>
      </div>

      {/* Model & Provider Selection */}
      <div
        className="rounded-xl border p-5 space-y-4"
        style={{
          background: 'var(--lg-content-surface)',
          borderColor: 'var(--lg-border-hairline)'
        }}
      >
        <div className="font-semibold text-[13px]" style={{ color: 'var(--lg-text-primary)' }}>
          模型与服务商
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="block text-[11px] font-medium" style={{ color: 'var(--lg-text-muted)' }}>
              优化服务商
            </label>
            <CustomSelect
              value={cfg?.providerId ?? ''}
              onChange={(v) => {
                const nextProvider = v || undefined
                const defaultModel =
                  nextProvider === 'deepseek'
                    ? 'deepseek-chat'
                    : providers.find((p) => p.id === nextProvider)?.models.find((m) => m.enabled)?.id ?? ''
                patchEnhancer({ providerId: nextProvider, modelId: defaultModel })
              }}
              options={[
                { value: '', label: '自动优先（已配 DeepSeek 则默认用）' },
                ...providers.map((p) => ({
                  value: p.id,
                  label: `${p.name}${p.hasApiKey || !p.requiresApiKey ? '（可用）' : '（未填 Key）'}`
                }))
              ]}
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-[11px] font-medium" style={{ color: 'var(--lg-text-muted)' }}>
              模型 ID（留空则自动使用默认便宜模型）
            </label>
            <input
              type="text"
              value={cfg?.modelId ?? ''}
              onChange={(e) =>
                patchEnhancer({
                  providerId: cfg?.providerId || 'deepseek',
                  modelId: e.target.value
                })
              }
              placeholder="如 deepseek-chat / gpt-4o-mini"
              className="ea-focus w-full h-9 px-3 rounded-lg border text-xs outline-none"
              style={{
                background: 'var(--lg-content-subtle)',
                borderColor: 'var(--lg-border-hairline)',
                color: 'var(--lg-text-primary)'
              }}
            />
          </div>
        </div>
      </div>

      {/* Rewrite Style & Custom Instruction */}
      <div
        className="rounded-xl border p-5 space-y-4"
        style={{
          background: 'var(--lg-content-surface)',
          borderColor: 'var(--lg-border-hairline)'
        }}
      >
        <div className="font-semibold text-[13px]" style={{ color: 'var(--lg-text-primary)' }}>
          改写风格与附加要求
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {(
            [
              { id: 'balanced', title: '均衡结构化', desc: '清晰具体，适合通用提问' },
              { id: 'coding', title: '编程工程风', desc: '补齐边界约束与验收标准' },
              { id: 'concise', title: '精简直出', desc: '去废话，紧凑保留核心指令' }
            ] as const
          ).map((item) => {
            const active = style === item.id
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => patchEnhancer({ style: item.id })}
                className="ea-focus text-left p-3.5 rounded-xl border cursor-pointer transition-colors"
                style={{
                  background: active ? 'var(--lg-blue-soft)' : 'var(--lg-content-subtle)',
                  borderColor: active ? 'var(--lg-border-blue)' : 'var(--lg-border-hairline)'
                }}
              >
                <div
                  className="font-semibold"
                  style={{ color: active ? 'var(--lg-blue)' : 'var(--lg-text-primary)' }}
                >
                  {item.title}
                </div>
                <div className="text-[11px] mt-1 leading-snug" style={{ color: 'var(--lg-text-muted)' }}>
                  {item.desc}
                </div>
              </button>
            )
          })}
        </div>

        <div className="space-y-1.5 pt-1">
          <label className="block text-[11px] font-medium" style={{ color: 'var(--lg-text-muted)' }}>
            可选自定义追加要求（例如：始终使用中文、不超过 120 字）
          </label>
          <input
            type="text"
            value={cfg?.customInstruction ?? ''}
            onChange={(e) => patchEnhancer({ customInstruction: e.target.value })}
            placeholder="留空则按所选风格自动润色..."
            className="ea-focus w-full h-9 px-3 rounded-lg border text-xs outline-none"
            style={{
              background: 'var(--lg-content-subtle)',
              borderColor: 'var(--lg-border-hairline)',
              color: 'var(--lg-text-primary)'
            }}
          />
        </div>
      </div>

      {/* Inline Live Test Runner */}
      <div
        className="rounded-xl border p-5 space-y-3.5"
        style={{
          background: 'var(--lg-content-surface)',
          borderColor: 'var(--lg-border-hairline)'
        }}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 font-semibold text-[13px]" style={{ color: 'var(--lg-text-primary)' }}>
            <MagicWand size={15} style={{ color: 'var(--lg-blue)' }} />
            <span>实时试跑验证</span>
          </div>
          {testing ? (
            <button
              type="button"
              onClick={cancelLiveTest}
              className="ea-focus h-8 px-3.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 cursor-pointer"
              style={{
                background: 'var(--lg-blue-soft)',
                borderColor: 'var(--lg-border-blue)',
                color: 'var(--lg-blue)'
              }}
            >
              <Stop size={11} weight="fill" />
              <span>停止生成</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={!sampleInput.trim()}
              onClick={() => void runLiveTest()}
              className="ea-focus lg-blue-btn h-8 px-3.5 rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              <Play size={11} weight="fill" />
              <span>立即测试优化</span>
            </button>
          )}
        </div>

        <textarea
          rows={2}
          value={sampleInput}
          onChange={(e) => setSampleInput(e.target.value)}
          placeholder="输入一句大白话测试优化效果..."
          className="ea-focus w-full p-3 rounded-lg border text-xs leading-relaxed outline-none resize-none"
          style={{
            background: 'var(--lg-content-subtle)',
            borderColor: 'var(--lg-border-hairline)',
            color: 'var(--lg-text-primary)'
          }}
        />

        {testOutput && (
          <div
            className="rounded-lg border p-3.5 space-y-2"
            style={{
              background: 'var(--lg-content-subtle)',
              borderColor: 'var(--lg-border-hairline)'
            }}
          >
            <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--lg-text-muted)' }}>
              <span>
                {testOutput.streaming
                  ? `流式生成中 · ${testOutput.modelLabel || 'AI 模型'}...`
                  : testOutput.mode === 'ai'
                    ? `AI 优化 · ${testOutput.modelLabel || '自定义模型'}`
                    : '本地结构化模板兜底（尚未配置可用 API Key）'}
              </span>
              {testOutput.latencyMs !== undefined && (
                <span className="ea-tabular">{testOutput.latencyMs} ms</span>
              )}
            </div>
            <div className="whitespace-pre-wrap leading-relaxed select-text" style={{ color: 'var(--lg-text-primary)' }}>
              {testOutput.text || (testOutput.streaming ? '正在连接模型...' : '')}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
