import {
  MagnifyingGlass,
  Minus,
  Square,
  X
} from '@phosphor-icons/react'
import { useShallow } from 'zustand/react/shallow'
import appIconUrl from '../../assets/app-icon.png'
import { useAppStore } from '../../stores/appStore'

export function Titlebar() {
  const setCmdkOpen = useAppStore(useShallow(state => state.setCmdkOpen))

  return (
    <header className="desktop-title ea-drag">
      <div className="desktop-title-left">
        <div className="desktop-brand">
          <img src={appIconUrl} alt="Ethan's Agent" />
          <span>Ethan&apos;s Agent</span>
        </div>


      </div>

      <div className="desktop-title-right ea-no-drag">
        <button
          type="button"
          className="spatial-cmd-pill"
          onClick={() => setCmdkOpen(true)}
          title="打开全局命令面板 (Ctrl+K)"
        >
          <MagnifyingGlass size={13} aria-hidden="true" />
          <span>搜索</span>
          <span className="spatial-cmd-kbd">Ctrl K</span>
        </button>

        <div className="desktop-window-actions">
          <button
            type="button"
            aria-label="最小化"
            onClick={() => void window.api.window.minimize()}
          >
            <Minus size={13} />
          </button>
          <button
            type="button"
            aria-label="切换最大化"
            onClick={() => void window.api.window.maximizeToggle()}
          >
            <Square size={11} />
          </button>
          <button
            type="button"
            aria-label="关闭"
            onClick={() => void window.api.window.close()}
          >
            <X size={13} />
          </button>
        </div>
      </div>
    </header>
  )
}
