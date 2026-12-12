import { ApplicationNav } from './components/layout/ApplicationNav'
import React, { lazy, Suspense, useEffect, useState } from 'react'
import { SessionView } from './components/layout/SessionView'
import { Titlebar } from './components/layout/Titlebar'
import { useAppStore } from './stores/appStore'

const LazyCommandPalette = lazy(() =>
  import('./components/command-palette/CommandPalette').then((m) => ({ default: m.CommandPalette }))
)
const LazySettingsView = lazy(() =>
  import('./components/settings/SettingsView').then((m) => ({ default: m.SettingsView }))
)

const ViewLoadingFallback: React.FC = () => (
  <div
    className="flex-1 flex items-center justify-center text-xs"
    style={{ color: 'var(--lg-text-muted)' }}
  >
    <div className="flex items-center gap-2">
      <span className="w-1.5 h-1.5 rounded-full lg-pulse-dot" style={{ background: 'var(--lg-blue)' }} />
      <span>加载视图中...</span>
    </div>
  </div>
)

class ViewErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props)
    this.state = { hasError: false, message: '' }
  }

  static getDerivedStateFromError(error: Error): { hasError: boolean; message: string } {
    return { hasError: true, message: error?.message || '界面渲染发生意外错误' }
  }

  componentDidCatch(error: Error): void {
    console.error('[ViewErrorBoundary]', error)
  }

  render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div
          className="flex-1 flex items-center justify-center p-8"
          style={{ background: 'var(--lg-content-surface)' }}
        >
          <div
            className="max-w-md w-full rounded-2xl border p-6 text-center space-y-3"
            style={{
              background: 'var(--lg-content-subtle)',
              borderColor: 'var(--lg-border-hairline)',
              boxShadow: 'var(--lg-shadow-sm)'
            }}
          >
            <div className="text-sm font-semibold" style={{ color: 'var(--lg-text-primary)' }}>
              当前视图出现异常，已自动隔离保护
            </div>
            <p className="text-xs break-words" style={{ color: 'var(--lg-text-muted)' }}>
              {this.state.message}
            </p>
            <div className="flex items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, message: '' })}
                className="ea-focus lg-blue-btn h-8 px-4 rounded-lg text-xs font-medium cursor-pointer"
              >
                恢复界面
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="ea-focus h-8 px-4 rounded-lg border text-xs font-medium cursor-pointer hover:opacity-85"
                style={{
                  background: 'var(--lg-content-surface)',
                  borderColor: 'var(--lg-border-hairline)',
                  color: 'var(--lg-text-secondary)'
                }}
              >
                重新加载
              </button>
            </div>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

export const App: React.FC = () => {
  const initialized = useAppStore((state) => state.initialized)
  const settingsOpen = useAppStore((state) => state.settingsOpen)
  const cmdkOpen = useAppStore((state) => state.cmdkOpen)
  const themeSetting = useAppStore((state) => state.settings?.theme ?? 'light')
  const bootstrap = useAppStore((state) => state.bootstrap)
  const handleStreamEvent = useAppStore((state) => state.handleStreamEvent)
  const handleCommandOutput = useAppStore((state) => state.handleCommandOutput)
  const [settingsMounted, setSettingsMounted] = useState(false)

  useEffect(() => {
    if (settingsOpen && !settingsMounted) {
      setSettingsMounted(true)
    }
  }, [settingsOpen, settingsMounted])

  useEffect(() => {
    const applyTheme = (): void => {
      const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches
      const resolved =
        themeSetting === 'dark' ? 'dark' : themeSetting === 'system' ? (prefersDark ? 'dark' : 'light') : 'light'
      document.documentElement.dataset.theme = resolved
    }
    applyTheme()
    if (themeSetting !== 'system' || !window.matchMedia) return
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    mq.addEventListener?.('change', applyTheme)
    return () => mq.removeEventListener?.('change', applyTheme)
  }, [themeSetting])

  useEffect(() => {
    void bootstrap()
    const unsubscribeStream = window.api.chat.onStreamEvent((event) => {
      handleStreamEvent(event)
    })
    const unsubscribeCmd = window.api.workspace.onCommandOutput((event) => {
      handleCommandOutput(event)
    })
    return () => {
      unsubscribeStream()
      unsubscribeCmd()
    }
  }, [bootstrap, handleStreamEvent, handleCommandOutput])

  useEffect(() => {
    let lastEscAt = 0
    const onKeyDown = (e: KeyboardEvent): void => {
      const state = useAppStore.getState()

      // Double-Esc shortcut: safely stop an active run without reaching for the mouse
      if (e.key === 'Escape' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
        const busy =
          state.agentStatus === 'streaming' ||
          state.agentStatus === 'executing_tools'
        if (busy && !state.cmdkOpen && !state.settingsOpen) {
          const now = Date.now()
          if (now - lastEscAt <= 850) {
            lastEscAt = 0
            e.preventDefault()
            void state.abortActiveRun()
          } else {
            lastEscAt = now
            state.showToast('再按一次 Esc 停止当前执行', 1400)
          }
        }
        return
      }

      const mod = e.ctrlKey || e.metaKey
      if (!mod) return
      const key = e.key.toLowerCase()

      if (key === 'k') {
        e.preventDefault()
        state.setCmdkOpen(!state.cmdkOpen)
      } else if (key === 'l') {
        e.preventDefault()
        if (state.settingsOpen) state.setSettingsOpen(false)
        if (state.primaryView !== 'sessions') state.openPrimaryView('sessions')
        requestAnimationFrame(() => {
          const input = document.querySelector<HTMLTextAreaElement>('textarea[data-composer-input="true"]')
          input?.focus()
        })
      } else if (e.shiftKey && key === 'd') {
        e.preventDefault()
        const currentTheme = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'
        const nextTheme = currentTheme === 'dark' ? 'light' : 'dark'
        void state.updateSettings({ theme: nextTheme })
        state.showToast(nextTheme === 'dark' ? '已切换为暖炭黑深色主题' : '已切换为暖白浅色主题', 1400)
      } else if (key === 'b') {
        e.preventDefault()
        const viewingSessions = state.primaryView === 'sessions' && !state.settingsOpen
        if (!viewingSessions) state.openPrimaryView('sessions')
        state.setSidebarOpen(!viewingSessions || !state.sidebarOpen)
      } else if (e.key === '\\') {
        e.preventDefault()
        const viewingSessions = state.primaryView === 'sessions' && !state.settingsOpen
        if (!viewingSessions) state.openPrimaryView('sessions')
        state.setDrawerOpen(!viewingSessions || !state.drawerOpen)
      } else if (key === 'n') {
        e.preventDefault()
        void state.createNewSession()
      } else if (key === ',') {
        e.preventDefault()
        state.setSettingsOpen(!state.settingsOpen, 'acp')
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  if (!initialized) {
    return (
      <div
        className="lg-canvas h-screen w-screen flex items-center justify-center text-xs"
        style={{ color: 'var(--lg-text-muted)' }}
      >
        <div className="flex items-center gap-2.5 lg-view-enter">
          <span className="w-2 h-2 rounded-full lg-pulse-dot" style={{ background: 'var(--lg-blue)' }} />
          <span>正在准备 Ethan&apos;s Agent...</span>
        </div>
      </div>
    )
  }

  const showSession = !settingsOpen
  return (
    <div
      className="lg-canvas h-screen w-screen flex flex-col overflow-hidden"
      style={{ color: 'var(--lg-text-primary)' }}
    >
      <Titlebar />

      <div className="application-body"><ApplicationNav /><div className="work-layout">
        <div className="work-outlet" hidden={!showSession}>
          <ViewErrorBoundary><SessionView /></ViewErrorBoundary>
        </div>
        {settingsMounted && (
          <div className="work-outlet" hidden={showSession}>
            <ViewErrorBoundary>
              <Suspense fallback={<ViewLoadingFallback />}>
                <LazySettingsView />
              </Suspense>
            </ViewErrorBoundary>
          </div>
        )}
      </div>

      </div>
      {cmdkOpen && (
        <Suspense fallback={null}>
          <LazyCommandPalette />
        </Suspense>
      )}
    </div>
  )
}

export default App
