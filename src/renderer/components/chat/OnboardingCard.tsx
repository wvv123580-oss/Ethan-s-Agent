import React, { useState } from 'react'
import { CheckCircle, FolderOpen, MagicWand, PlugsConnected, X } from '@phosphor-icons/react'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '../../stores/appStore'

const DISMISSED_KEY = 'ethans-agent:onboarding-dismissed-v22'

export const OnboardingCard: React.FC = () => {
  const [dismissed, setDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(DISMISSED_KEY) === '1'
    } catch {
      return false
    }
  })

  const {
    acpState,
    codexAcpState,
    providers,
    workspaces,
    activeWorkspaceId,
    setSettingsOpen,
    bindFolderToActiveSession
  } = useAppStore(
    useShallow((s) => ({
      acpState: s.acpState,
      codexAcpState: s.codexAcpState,
      providers: s.providers,
      workspaces: s.workspaces,
      activeWorkspaceId: s.activeWorkspaceId,
      setSettingsOpen: s.setSettingsOpen,
      bindFolderToActiveSession: s.bindFolderToActiveSession
    }))
  )

  if (dismissed) return null

  const engineReady =
    acpState?.status === 'connected' ||
    codexAcpState?.status === 'connected' ||
    providers.some((p) => p.enabled && (p.hasApiKey || !p.requiresApiKey) && p.models.length > 0)
  const enhancerReady = providers.some(
    (p) => p.enabled && (p.hasApiKey || !p.requiresApiKey) && (p.id === 'deepseek' || p.models.length > 0)
  )
  const activeWs = workspaces.find((w) => w.id === activeWorkspaceId)
  const folderReady = Boolean(activeWs?.rootPath)

  // Auto-hide once all 3 onboarding steps are complete
  if (engineReady && enhancerReady && folderReady) return null

  const dismiss = (): void => {
    setDismissed(true)
    try {
      localStorage.setItem(DISMISSED_KEY, '1')
    } catch {
      // ignore
    }
  }

  const steps = [
    {
      done: engineReady,
      icon: PlugsConnected,
      title: '连接 AI 引擎',
      desc: engineReady ? '已检测到可用引擎' : '连接反重力 / Codex ACP 或配置 API',
      action: () => setSettingsOpen(true, 'acp'),
      actionLabel: engineReady ? '已就绪' : '去连接'
    },
    {
      done: enhancerReady,
      icon: MagicWand,
      title: '开启流式提示词优化',
      desc: enhancerReady ? '已可用（点输入框魔法棒）' : '填 DeepSeek Key 即可低价润色',
      action: () => setSettingsOpen(true, 'prompt-enhancer'),
      actionLabel: enhancerReady ? '已就绪' : '去配置'
    },
    {
      done: folderReady,
      icon: FolderOpen,
      title: '绑定项目文件夹',
      desc: folderReady ? `当前目录：${activeWs?.name}` : '挂载目录后支持改代码与预览',
      action: () => void bindFolderToActiveSession(),
      actionLabel: folderReady ? '已绑定' : '选目录'
    }
  ]

  return (
    <div
      className="w-full max-w-2xl rounded-2xl border p-4 space-y-3 text-left lg-panel-enter"
      style={{
        background: 'var(--lg-content-surface)',
        borderColor: 'var(--lg-border-hairline)'
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs font-semibold" style={{ color: 'var(--lg-text-primary)' }}>
          30 秒快速上手清单
        </div>
        <button
          type="button"
          onClick={dismiss}
          className="ea-focus p-1 rounded-md hover:bg-black/5 cursor-pointer"
          style={{ color: 'var(--lg-text-muted)' }}
          title="不再显示"
          aria-label="关闭快速上手清单"
        >
          <X size={13} />
        </button>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        {steps.map((step) => {
          const Icon = step.icon
          return (
            <button
              key={step.title}
              type="button"
              onClick={step.action}
              className="ea-focus text-left p-3 rounded-xl border cursor-pointer transition-colors hover:border-[var(--lg-border-strong)] space-y-1.5"
              style={{
                background: 'var(--lg-content-subtle)',
                borderColor: 'var(--lg-border-hairline)'
              }}
            >
              <div className="flex items-center justify-between gap-1.5">
                <Icon
                  size={15}
                  style={{ color: step.done ? 'var(--lg-success)' : 'var(--lg-blue)' }}
                />
                {step.done ? (
                  <CheckCircle size={14} weight="fill" style={{ color: 'var(--lg-success)' }} />
                ) : (
                  <span className="text-[10.5px] font-medium" style={{ color: 'var(--lg-blue)' }}>
                    {step.actionLabel}
                  </span>
                )}
              </div>
              <div className="text-xs font-semibold" style={{ color: 'var(--lg-text-primary)' }}>
                {step.title}
              </div>
              <div className="text-[11px] leading-snug truncate" style={{ color: 'var(--lg-text-muted)' }}>
                {step.desc}
              </div>
            </button>
          )
        })}
      </div>
    </div>
  )
}
