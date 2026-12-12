import { ChatsCircle, GearSix, Plus } from '@phosphor-icons/react'
import { startTransition } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '../../stores/appStore'

export function ApplicationNav() {
  const { settingsOpen, open, settings, create } = useAppStore(
    useShallow((s) => ({
      settingsOpen: s.settingsOpen,
      open: s.openPrimaryView,
      settings: s.setSettingsOpen,
      create: s.createNewSession
    }))
  )

  return (
    <aside className="application-nav" aria-label="应用导航">
      <button
        type="button"
        className="surface-button surface-primary nav-create"
        aria-label="新建会话"
        title="新建会话 (Ctrl+N)"
        onClick={() => void create()}
      >
        <Plus size={16} weight="bold" />
      </button>
      <nav className="spatial-nav-pills" aria-label="主导航">
        <button
          type="button"
          className="spatial-nav-pill"
          aria-label="会话"
          title="会话"
          aria-current={!settingsOpen ? 'page' : undefined}
          onClick={() => startTransition(() => open('sessions'))}
        >
          <ChatsCircle size={18} weight={!settingsOpen ? 'fill' : 'regular'} />
        </button>
      </nav>
      <div className="nav-bottom">
        <button
          type="button"
          className="spatial-nav-pill"
          aria-label="设置"
          title="设置 (Ctrl+,)"
          aria-current={settingsOpen ? 'page' : undefined}
          onClick={() => startTransition(() => settings(!settingsOpen))}
        >
          <GearSix size={18} weight={settingsOpen ? 'fill' : 'regular'} />
        </button>
      </div>
    </aside>
  )
}
