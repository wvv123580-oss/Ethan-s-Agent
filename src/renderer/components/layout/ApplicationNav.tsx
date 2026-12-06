import { ChatsCircle, FolderSimple, GearSix, SquaresFour, Plus } from '@phosphor-icons/react'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '../../stores/appStore'

const destinations = [
  { id: 'dashboard', label: '工作台', icon: SquaresFour },
  { id: 'sessions', label: '会话', icon: ChatsCircle },
  { id: 'projects', label: '项目', icon: FolderSimple }
] as const

export function ApplicationNav() {
  const { view, settingsOpen, open, settings, create } = useAppStore(useShallow(s => ({
    view: s.primaryView, settingsOpen: s.settingsOpen, open: s.openPrimaryView,
    settings: s.setSettingsOpen, create: s.createNewSession
  })))
  return <aside className="application-nav" aria-label="应用导航">
    <button className="surface-button surface-primary nav-create" aria-label="新建会话" title="新建会话 (Ctrl+N)" onClick={() => void create()}><Plus size={16} weight="bold" /></button>
    <nav className="spatial-nav-pills" aria-label="主导航">
      {destinations.map(({id,label,icon:Icon}) => <button key={id} className="spatial-nav-pill" aria-label={label} title={label} aria-current={!settingsOpen && view === id ? 'page' : undefined} onClick={() => open(id)}><Icon size={18} weight={!settingsOpen && view === id ? 'fill' : 'regular'} /></button>)}
    </nav>
    <div className="nav-bottom"><button className="spatial-nav-pill" aria-label="设置" title="设置 (Ctrl+,)" aria-current={settingsOpen ? 'page' : undefined} onClick={() => settings(!settingsOpen)}><GearSix size={18} weight={settingsOpen ? 'fill' : 'regular'} /></button></div>
  </aside>
}
