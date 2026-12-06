import { useShallow } from 'zustand/react/shallow'
import React, { useEffect, useRef, useState } from 'react'
import { MagnifyingGlass } from '@phosphor-icons/react'
import type { SessionSearchHit } from '../../../shared/types/workspace'
import { useAppStore } from '../../stores/appStore'

interface CmdItem {
  id: string
  label: string
  sublabel?: string
  shortcut?: string
  run: () => void | Promise<void>
}

export const CommandPalette: React.FC = () => {
  const {
    cmdkOpen,
    drawerOpen,
    sidebarOpen,
    settings,
    sessions,
    activeSession,
    setCmdkOpen,
    setDrawerOpen,
    setSidebarOpen,
    setSettingsOpen,
    createNewSession,
    bindFolderToActiveSession,
    forkSession,
    exportActiveSessionMarkdown,
    selectSession,
    jumpToSessionMessage,
    updateSettings,
    compactContext
  } = useAppStore(useShallow((state) => ({
    cmdkOpen: state.cmdkOpen,
    drawerOpen: state.drawerOpen,
    sidebarOpen: state.sidebarOpen,
    settings: state.settings,
    sessions: state.sessions,
    activeSession: state.activeSession,
    setCmdkOpen: state.setCmdkOpen,
    setDrawerOpen: state.setDrawerOpen,
    setSidebarOpen: state.setSidebarOpen,
    setSettingsOpen: state.setSettingsOpen,
    createNewSession: state.createNewSession,
    bindFolderToActiveSession: state.bindFolderToActiveSession,
    forkSession: state.forkSession,
    exportActiveSessionMarkdown: state.exportActiveSessionMarkdown,
    selectSession: state.selectSession,
    jumpToSessionMessage: state.jumpToSessionMessage,
    updateSettings: state.updateSettings,
    compactContext: state.compactContext
  })))

  const [query, setQuery] = useState('')
  const [selectedIdx, setSelectedIdx] = useState(0)
  const [searchHits, setSearchHits] = useState<SessionSearchHit[]>([])
  const [rendered, setRendered] = useState(cmdkOpen)
  const [closing, setClosing] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const q = query.trim()
    if (!cmdkOpen || q.length < 2) {
      setSearchHits([])
      return
    }
    let cancelled = false
    const timer = setTimeout(() => {
      void window.api.session
        .search(q, 10)
        .then((hits) => {
          if (!cancelled) setSearchHits(hits)
        })
        .catch(() => {
          if (!cancelled) setSearchHits([])
        })
    }, 120)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [cmdkOpen, query])

  useEffect(() => {
    if (cmdkOpen) {
      setRendered(true)
      setClosing(false)
      setQuery('')
      setSelectedIdx(0)
      const t = setTimeout(() => inputRef.current?.focus(), 20)
      return () => clearTimeout(t)
    }
    if (rendered) {
      setClosing(true)
      const t = setTimeout(() => {
        setRendered(false)
        setClosing(false)
      }, 180)
      return () => clearTimeout(t)
    }
    return undefined
  }, [cmdkOpen, rendered])

  if (!rendered) return null

  const commands: CmdItem[] = [
    {
      id: 'new-acp-session',
      label: '新建 Google Antigravity ACP 对话',
      shortcut: 'ACP',
      run: () => createNewSession('antigravity-acp')
    },
    {
      id: 'new-codex-acp-session',
      label: '新建 Codex ACP 对话',
      shortcut: 'Codex',
      run: () => createNewSession('codex-acp')
    },
    {
      id: 'new-api-session',
      label: '新建第三方 API 对话',
      shortcut: 'API',
      run: () => createNewSession('third-party-api')
    },
    {
      id: 'open-acp-settings',
      label: '打开 ACP 引擎连接与路径设置（反重力 / Codex）',
      shortcut: 'ACP',
      run: () => setSettingsOpen(true, 'acp')
    },
    ...(activeSession
      ? [
          {
            id: 'bind-session-workspace',
            label: '为当前对话绑定 / 更换专属文件夹',
            shortcut: '工作区',
            run: () => bindFolderToActiveSession()
          },
          {
            id: 'fork-session',
            label: '从当前对话创建分支',
            shortcut: '分支',
            run: () => forkSession()
          },
          {
            id: 'export-md',
            label: '导出当前对话为文档 (.md)',
            shortcut: '导出',
            run: () => exportActiveSessionMarkdown()
          }
        ]
      : []),
    {
      id: 'toggle-drawer',
      label: '展开 / 收起右侧工作抽屉 (Diff · 文件树 · 命令日志)',
      shortcut: 'Ctrl+\\',
      run: () => setDrawerOpen(!drawerOpen)
    },
    {
      id: 'toggle-sidebar',
      label: '折叠 / 展开左侧边栏',
      shortcut: 'Ctrl+B',
      run: () => setSidebarOpen(!sidebarOpen)
    },
    {
      id: 'open-mcp',
      label: '管理扩展工具服务',
      run: () => setSettingsOpen(true, 'mcp')
    },
    {
      id: 'open-agents',
      label: '管理助手角色预设',
      run: () => setSettingsOpen(true, 'agents')
    },
    {
      id: 'open-tasks',
      label: '管理定时任务',
      run: () => setSettingsOpen(true, 'tasks')
    },
    {
      id: 'open-memory',
      label: '管理长期记忆',
      run: () => setSettingsOpen(true, 'memory')
    },
    {
      id: 'open-skills',
      label: '管理技能与常用模板',
      run: () => setSettingsOpen(true, 'skills')
    },
    {
      id: 'open-voice',
      label: '配置语音输入与识别',
      run: () => setSettingsOpen(true, 'voice')
    },
    {
      id: 'open-terminal',
      label: '配置终端环境与命令白名单',
      run: () => setSettingsOpen(true, 'terminal')
    },
    {
      id: 'open-usage',
      label: '查看用量统计与消耗趋势',
      run: () => setSettingsOpen(true, 'usage')
    },
    {
      id: 'toggle-theme',
      label: '切换外观主题 (浅色 / 深色)',
      shortcut: settings?.theme === 'dark' ? '深色' : '浅色',
      run: () =>
        updateSettings({ theme: settings?.theme === 'dark' ? 'light' : 'dark' })
    },
    {
      id: 'toggle-lang',
      label: '切换界面语言 (中文 / English)',
      run: () =>
        updateSettings({ language: settings?.language === 'zh' ? 'en' : 'zh' })
    },
    {
      id: 'open-settings',
      label: '打开多厂商与自定义 API 设置中心',
      shortcut: 'Ctrl+,',
      run: () => setSettingsOpen(true, 'providers')
    },
    {
      id: 'compact-ctx',
      label: '一键压缩当前会话上下文 (Context Compaction)',
      run: () => compactContext()
    },
    ...sessions.slice(0, 8).map((s) => ({
      id: `sess-${s.id}`,
      label: `跳转会话: ${s.title}`,
      shortcut: s.modelId,
      run: () => selectSession(s.id)
    }))
  ]

  const filteredCommands = commands.filter((c) =>
    c.label.toLowerCase().includes(query.trim().toLowerCase())
  )
  const messageHitItems: CmdItem[] = searchHits.map((hit) => ({
    id: `hit-${hit.sessionId}-${hit.messageId}`,
    label: `${hit.sessionTitle}`,
    sublabel: `${hit.role === 'user' ? '我' : '助手'}：${hit.snippet}`,
    shortcut: '直达消息',
    run: () => jumpToSessionMessage(hit.sessionId, hit.messageId)
  }))
  const filtered = [...filteredCommands, ...messageHitItems]

  const runSelected = (idx: number): void => {
    const item = filtered[idx]
    if (!item) return
    setCmdkOpen(false)
    void item.run()
  }

  return (
    <div
      className={`${closing ? 'lg-scrim-exit' : 'lg-scrim-enter'} fixed inset-0 z-50 flex items-start justify-center pt-20 px-4`}
      style={{ background: 'var(--lg-scrim)' }}
      role="dialog"
      aria-modal="true"
      aria-label="全局命令面板"
      onClick={(e) => {
        if (e.target === e.currentTarget) setCmdkOpen(false)
      }}
    >
      <div className={`lg-popover ${closing ? 'lg-modal-exit' : 'lg-modal-enter'} w-full max-w-lg rounded-xl overflow-hidden`}>
        <div
          className="flex items-center gap-2.5 px-4 py-3 border-b"
          style={{ borderColor: 'var(--lg-border-hairline)' }}
        >
          <MagnifyingGlass size={15} style={{ color: 'var(--lg-blue)' }} aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setSelectedIdx(0)
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return
              if (e.key === 'Escape') {
                e.preventDefault()
                setCmdkOpen(false)
              } else if (e.key === 'ArrowDown') {
                e.preventDefault()
                if (filtered.length > 0) {
                  setSelectedIdx((i) => Math.min(filtered.length - 1, i + 1))
                }
              } else if (e.key === 'ArrowUp') {
                e.preventDefault()
                setSelectedIdx((i) => Math.max(0, i - 1))
              } else if (e.key === 'Enter') {
                e.preventDefault()
                runSelected(selectedIdx)
              }
            }}
            placeholder="输入命令、关键词搜全文历史消息、切换会话或打开设置..."
            className="flex-1 bg-transparent text-sm focus:outline-none"
            style={{ color: 'var(--lg-text-primary)' }}
          />
          <kbd
            className="ea-mono text-xs px-2 py-0.5 rounded-full border"
            style={{
              background: 'rgba(255, 255, 255, 0.8)',
              borderColor: 'var(--lg-border-hairline)',
              color: 'var(--lg-text-muted)'
            }}
          >
            Esc
          </kbd>
        </div>

        <div className="max-h-72 overflow-y-auto ea-scroll p-2 space-y-1 text-xs">
          {filtered.length === 0 ? (
            <div className="px-3 py-4 text-center" style={{ color: 'var(--lg-text-muted)' }}>
              未找到匹配指令
            </div>
          ) : (
            filtered.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                onClick={() => runSelected(idx)}
                className="ea-focus lg-interactive w-full text-left px-3 py-2 rounded-xl flex items-center justify-between gap-3 cursor-pointer hover:bg-orange-50/70"
                style={{
                  background: idx === selectedIdx ? 'var(--lg-blue-soft)' : undefined,
                  color: idx === selectedIdx ? 'var(--lg-blue)' : 'var(--lg-text-primary)'
                }}
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{item.label}</div>
                  {item.sublabel && (
                    <div className="truncate text-[11px] mt-0.5" style={{ color: 'var(--lg-text-muted)' }}>
                      {item.sublabel}
                    </div>
                  )}
                </div>
                {item.shortcut && (
                  <kbd className="ea-mono text-xs shrink-0" style={{ color: 'var(--lg-text-muted)' }}>
                    {item.shortcut}
                  </kbd>
                )}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
