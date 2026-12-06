import { useShallow } from 'zustand/react/shallow'
import React, { useEffect, useState } from 'react'
import { Check, Plus } from '@phosphor-icons/react'
import { useAppStore } from '../../stores/appStore'
import { CustomSelect } from '../ui/CustomSelect'

function parseEnvText(raw: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const line of raw.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eqIdx = trimmed.indexOf('=')
    if (eqIdx > 0) {
      const k = trimmed.slice(0, eqIdx).trim()
      const v = trimmed.slice(eqIdx + 1).trim()
      if (k) out[k] = v
    }
  }
  return out
}

function formatEnvText(rec?: Record<string, string>): string {
  if (!rec) return ''
  return Object.entries(rec)
    .map(([k, v]) => `${k}=${v}`)
    .join('\n')
}

export const TerminalSettingsPanel: React.FC = () => {
  const { settings, updateSettings } = useAppStore(useShallow((state) => ({
    settings: state.settings,
    updateSettings: state.updateSettings
  })))

  const [defaultShell, setDefaultShell] = useState<'powershell' | 'cmd' | 'bash'>(
    settings?.defaultShell ?? 'powershell'
  )
  const [timeoutSec, setTimeoutSec] = useState(
    String(settings?.terminal?.defaultTimeoutSec ?? 60)
  )
  const [maxOutputChars, setMaxOutputChars] = useState(
    String(settings?.terminal?.maxOutputChars ?? 32000)
  )
  const [envText, setEnvText] = useState(formatEnvText(settings?.terminal?.customEnv))
  const [newPrefix, setNewPrefix] = useState('')
  const [savedNotice, setSavedNotice] = useState(false)

  const serializedCustomEnv = formatEnvText(settings?.terminal?.customEnv)

  useEffect(() => {
    if (!settings) return
    setDefaultShell(settings.defaultShell)
    setTimeoutSec(String(settings.terminal?.defaultTimeoutSec ?? 60))
    setMaxOutputChars(String(settings.terminal?.maxOutputChars ?? 32000))
    setEnvText(serializedCustomEnv)
    // Only sync when terminal-specific settings change so whitelist edits don't discard unsaved form fields
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    settings?.defaultShell,
    settings?.terminal?.defaultTimeoutSec,
    settings?.terminal?.maxOutputChars,
    serializedCustomEnv
  ])

  if (!settings) return null

  const handleSave = async (): Promise<void> => {
    const parsedTimeout = Math.min(600, Math.max(5, Number(timeoutSec) || 60))
    const parsedMaxChars = Math.min(200000, Math.max(4000, Number(maxOutputChars) || 32000))
    await updateSettings({
      defaultShell,
      terminal: {
        defaultTimeoutSec: parsedTimeout,
        customEnv: parseEnvText(envText),
        maxOutputChars: parsedMaxChars
      }
    })
    setSavedNotice(true)
    setTimeout(() => setSavedNotice(false), 2000)
  }

  const handleAddWhitelist = async (): Promise<void> => {
    const val = newPrefix.trim()
    if (!val) return
    if (!settings.commandWhitelist.includes(val)) {
      await updateSettings({
        commandWhitelist: [...settings.commandWhitelist, val]
      })
    }
    setNewPrefix('')
  }

  return (
    <div className="max-w-2xl space-y-5 text-xs">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold" style={{ color: 'var(--lg-text-primary)' }}>
            终端设置
          </h2>
          <p className="mt-1" style={{ color: 'var(--lg-text-muted)' }}>
            控制助手执行本地命令时使用的终端环境、超时保护、附加环境变量与免确认白名单。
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
              命令运行环境
            </div>
            <div className="mt-0.5" style={{ color: 'var(--lg-text-muted)' }}>
              Windows 推荐 PowerShell；若需兼容批处理脚本可切换 CMD
            </div>
          </div>
          <CustomSelect
            value={defaultShell}
            onChange={(v) => setDefaultShell(v as 'powershell' | 'cmd' | 'bash')}
            className="ea-mono min-w-[132px]"
            options={[
              { value: 'powershell', label: 'PowerShell' },
              { value: 'cmd', label: 'CMD' },
              { value: 'bash', label: 'Bash' }
            ]}
          />
        </div>

        <div
          className="pt-3 border-t grid grid-cols-1 sm:grid-cols-2 gap-3"
          style={{ borderColor: 'var(--lg-border-hairline)' }}
        >
          <div>
            <label className="block font-medium mb-1" style={{ color: 'var(--lg-text-secondary)' }}>
              单次命令默认超时（秒）
            </label>
            <input
              type="number"
              min={5}
              max={600}
              value={timeoutSec}
              onChange={(e) => setTimeoutSec(e.target.value)}
              className="ea-focus ea-tabular w-full h-9 px-3 rounded-lg border bg-white"
              style={{ borderColor: 'var(--lg-border-hairline)', color: 'var(--lg-text-primary)' }}
            />
          </div>
          <div>
            <label className="block font-medium mb-1" style={{ color: 'var(--lg-text-secondary)' }}>
              单次输出保留上限（字符）
            </label>
            <input
              type="number"
              min={4000}
              max={200000}
              step={2000}
              value={maxOutputChars}
              onChange={(e) => setMaxOutputChars(e.target.value)}
              className="ea-focus ea-tabular w-full h-9 px-3 rounded-lg border bg-white"
              style={{ borderColor: 'var(--lg-border-hairline)', color: 'var(--lg-text-primary)' }}
            />
          </div>
        </div>

        <div className="pt-3 border-t space-y-1.5" style={{ borderColor: 'var(--lg-border-hairline)' }}>
          <label className="block font-medium" style={{ color: 'var(--lg-text-primary)' }}>
            附加环境变量（每行一条 <code className="ea-mono">KEY=VALUE</code>）
          </label>
          <textarea
            rows={3}
            value={envText}
            onChange={(e) => setEnvText(e.target.value)}
            placeholder={'HTTP_PROXY=http://127.0.0.1:7890\nNODE_ENV=development'}
            className="ea-focus ea-mono w-full p-2.5 rounded-lg border resize-y bg-white leading-relaxed"
            style={{ borderColor: 'var(--lg-border-hairline)', color: 'var(--lg-text-primary)' }}
          />
        </div>
      </div>

      {/* Command Whitelist */}
      <div className="lg-surface-card rounded-xl p-4 space-y-3">
        <div>
          <div className="font-semibold" style={{ color: 'var(--lg-text-primary)' }}>
            已信任的命令白名单
          </div>
          <div className="mt-0.5" style={{ color: 'var(--lg-text-muted)' }}>
            在「操作前询问」模式下，匹配这些前缀的安全命令无需每次弹窗确认（危险破坏性命令仍会被自动拦截）。
          </div>
        </div>

        <div className="flex gap-2">
          <input
            type="text"
            value={newPrefix}
            onChange={(e) => setNewPrefix(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                void handleAddWhitelist()
              }
            }}
            placeholder="输入命令前缀，如 pnpm test * 或 git diff *"
            className="ea-focus ea-mono flex-1 h-8 px-3 rounded-lg border bg-white"
            style={{ borderColor: 'var(--lg-border-hairline)', color: 'var(--lg-text-primary)' }}
          />
          <button
            type="button"
            onClick={() => void handleAddWhitelist()}
            className="ea-focus lg-interactive h-8 px-3 rounded-lg border font-medium flex items-center gap-1 cursor-pointer bg-white hover:bg-zinc-50"
            style={{ borderColor: 'var(--lg-border-hairline)', color: 'var(--lg-text-primary)' }}
          >
            <Plus size={12} aria-hidden="true" />
            <span>添加</span>
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5 ea-mono">
          {settings.commandWhitelist.map((prefix) => (
            <span
              key={prefix}
              className="lg-chip-enter inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border"
              style={{
                background: 'var(--lg-content-subtle)',
                borderColor: 'var(--lg-border-hairline)'
              }}
            >
              {prefix}
              <button
                type="button"
                onClick={() =>
                  void updateSettings({
                    commandWhitelist: settings.commandWhitelist.filter((p) => p !== prefix)
                  })
                }
                className="lg-interactive cursor-pointer hover:opacity-75"
                aria-label={`移除 ${prefix}`}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}
