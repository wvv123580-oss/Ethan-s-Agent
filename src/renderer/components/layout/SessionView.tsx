import { lazy, Suspense, useEffect, useState } from 'react'
import { ArrowsLeftRight, FolderOpen, SidebarSimple, X } from '@phosphor-icons/react'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '../../stores/appStore'
import { ChatCanvas } from '../chat/ChatCanvas'
import { EngineBridgeModal } from '../chat/EngineBridgeModal'
import { Sidebar } from '../sidebar/Sidebar'

const LazyRightDrawer = lazy(() =>
  import('../drawer/RightDrawer').then((m) => ({ default: m.RightDrawer }))
)

export function SessionView() {
  const {
    active, sessions, tabs, sidebarOpen, drawerOpen, selectSession, closeSessionTab,
    setSidebarOpen, setDrawerOpen
  } = useAppStore(useShallow((state) => ({
    active: state.activeSession,
    sessions: state.sessions,
    tabs: state.openTabIds,
    sidebarOpen: state.sidebarOpen,
    drawerOpen: state.drawerOpen,
    selectSession: state.selectSession,
    closeSessionTab: state.closeSessionTab,
    setSidebarOpen: state.setSidebarOpen,
    setDrawerOpen: state.setDrawerOpen
  })))
  const [drawerMounted, setDrawerMounted] = useState(drawerOpen)
  const [bridgeOpen, setBridgeOpen] = useState(false)

  useEffect(() => {
    if (drawerOpen && !drawerMounted) {
      setDrawerMounted(true)
    }
  }, [drawerOpen, drawerMounted])

  return (
    <div className="session-studio">
      <Sidebar />
      <div className="session-editor">
        <div className="session-tools" aria-label="会话标签和操作">
          <button
            type="button"
            className="surface-icon"
            aria-label="会话列表"
            aria-pressed={sidebarOpen}
            title="切换会话列表 (Ctrl+B)"
            onClick={() => setSidebarOpen(!sidebarOpen)}
          >
            <SidebarSimple size={17} />
          </button>
          <div className="session-tabs ea-scroll" aria-label="已打开的会话">
            {tabs.map((id) => {
              const session = sessions.find((item) => item.id === id)
              if (!session) return null
              return (
                <div className="studio-tab" data-selected={id === active?.id} key={id}>
                  <button
                    type="button"
                    aria-current={id === active?.id ? 'true' : undefined}
                    onClick={() => void selectSession(id)}
                    title={session.title}
                  >
                    {session.title}
                  </button>
                  {tabs.length > 1 && (
                    <button
                      type="button"
                      className="studio-tab-close"
                      aria-label={`关闭 ${session.title}`}
                      onClick={() => closeSessionTab(id)}
                    >
                      <X size={12} />
                    </button>
                  )}
                </div>
              )
            })}
          </div>
          <button
            type="button"
            className="surface-button inspector-toggle"
            title="跨引擎一键接力或双引擎同台对比"
            onClick={() => setBridgeOpen(true)}
          >
            <ArrowsLeftRight size={15} />
            <span>接力 / 对比</span>
          </button>
          <button
            type="button"
            className="surface-button inspector-toggle"
            aria-pressed={drawerOpen}
            title="打开文件、命令与预览器 (Ctrl+\)"
            onClick={() => setDrawerOpen(!drawerOpen)}
          >
            <FolderOpen size={16} />
            <span>工作区</span>
          </button>
        </div>
        <div className="session-work-area">
          <ChatCanvas />
        </div>
      </div>
      {drawerMounted && (
        <Suspense fallback={null}>
          <LazyRightDrawer />
        </Suspense>
      )}
      <EngineBridgeModal open={bridgeOpen} onClose={() => setBridgeOpen(false)} />
    </div>
  )
}
