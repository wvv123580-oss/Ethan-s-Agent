import { useShallow } from 'zustand/react/shallow'
import { version as appVersion } from '../../../../package.json'
import React, { startTransition, useMemo, useRef, useState } from 'react'
import {
  FolderSimple,
  MagnifyingGlass,
  PencilSimple,
  Plus,
  PushPin,
  Trash
} from '@phosphor-icons/react'
import { useTranslation } from 'react-i18next'
import type { SessionSummary, Workspace } from '../../../shared/types/workspace'
import { useAppStore } from '../../stores/appStore'
import { QuotaPopoverButton } from '../quota/QuotaPopoverButton'

function formatRelativeTime(ts: number): string {
  const diffMin = Math.floor((Date.now() - ts) / 60000)
  if (diffMin < 1) return '刚刚'
  if (diffMin < 60) return `${diffMin}m`
  const diffHr = Math.floor(diffMin / 60)
  if (diffHr < 24) return `${diffHr}h`
  return `${Math.floor(diffHr / 24)}d`
}

function groupByTime(
  sessions: SessionSummary[]
): Array<{
  key: string
  label?: string
  i18nKey?: 'today' | 'yesterday' | 'earlier'
  items: SessionSummary[]
}> {
  const now = new Date()
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const startOfYesterday = startOfToday - 86400000

  const pinned: SessionSummary[] = []
  const today: SessionSummary[] = []
  const yesterday: SessionSummary[] = []
  const earlier: SessionSummary[] = []

  for (const s of sessions) {
    if (s.pinned) pinned.push(s)
    else if (s.updatedAt >= startOfToday) today.push(s)
    else if (s.updatedAt >= startOfYesterday) yesterday.push(s)
    else earlier.push(s)
  }

  return [
    { key: 'pinned', label: '已置顶', items: pinned },
    { key: 'today', i18nKey: 'today' as const, items: today },
    { key: 'yesterday', i18nKey: 'yesterday' as const, items: yesterday },
    { key: 'earlier', i18nKey: 'earlier' as const, items: earlier }
  ].filter((g) => g.items.length > 0)
}

export const Sidebar: React.FC = () => {
  const { t } = useTranslation()
  const {
    workspaces,
    sessions,
    activeSession,
    acpState,
    codexAcpState,
    sidebarOpen,
    sidebarGroupMode,
    selectSession,
    createNewSession,
    deleteSession,
    renameSession,
    togglePinSession,
    setSidebarGroupMode,
    setSettingsOpen,
    setCmdkOpen
  } = useAppStore(useShallow((state) => ({
    workspaces: state.workspaces,
    sessions: state.sessions,
    activeSession: state.activeSession,
    acpState: state.acpState,
    codexAcpState: state.codexAcpState,
    sidebarOpen: state.sidebarOpen,
    sidebarGroupMode: state.sidebarGroupMode,
    selectSession: state.selectSession,
    createNewSession: state.createNewSession,
    deleteSession: state.deleteSession,
    renameSession: state.renameSession,
    togglePinSession: state.togglePinSession,
    setSidebarGroupMode: state.setSidebarGroupMode,
    setSettingsOpen: state.setSettingsOpen,
    setCmdkOpen: state.setCmdkOpen
  })))

  const [sessionFilter, setSessionFilter] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingTitle, setEditingTitle] = useState('')
  const renameInputRef = useRef<HTMLInputElement>(null)

  const workspaceMap = useMemo(() => {
    const map = new Map<string, Workspace>()
    for (const ws of workspaces) map.set(ws.id, ws)
    return map
  }, [workspaces])

  const filteredSessions = sessions.filter((s) => {
    const q = sessionFilter.trim().toLowerCase()
    if (!q) return true
    const ws = workspaceMap.get(s.workspaceId)
    return (
      s.title.toLowerCase().includes(q) ||
      Boolean(ws?.rootPath && ws.name.toLowerCase().includes(q))
    )
  })

  const projectGroups = useMemo(() => {
    const map = new Map<
      string,
      { wsId: string; name: string; hasFolder: boolean; items: SessionSummary[] }
    >()
    for (const s of filteredSessions) {
      const ws = workspaceMap.get(s.workspaceId)
      const hasFolder = Boolean(ws?.rootPath)
      const key = hasFolder ? s.workspaceId : 'ws-general'
      const entry = map.get(key) ?? {
        wsId: key,
        name: hasFolder ? (ws?.name ?? '本地文件夹') : '通用对话',
        hasFolder,
        items: []
      }
      entry.items.push(s)
      map.set(key, entry)
    }
    return [...map.values()].sort((a, b) => {
      if (a.hasFolder !== b.hasFolder) return a.hasFolder ? -1 : 1
      return (b.items[0]?.updatedAt ?? 0) - (a.items[0]?.updatedAt ?? 0)
    })
  }, [filteredSessions, workspaceMap])

  const timeGroups = useMemo(() => groupByTime(filteredSessions), [filteredSessions])

  const anyAcpConnected =
    acpState?.status === 'connected' || codexAcpState?.status === 'connected'
  const anyAcpConnecting =
    acpState?.status === 'connecting' || codexAcpState?.status === 'connecting'
  const acpReady =
    anyAcpConnected || Boolean(acpState?.cliDetected) || Boolean(codexAcpState?.cliDetected)
  const acpStatusTitle = (() => {
    const connected: string[] = []
    if (acpState?.status === 'connected') connected.push('Google 反重力')
    if (codexAcpState?.status === 'connected') connected.push('Codex ACP')
    if (connected.length > 0) {
      return `${connected.join(' & ')} 已连接 · 点击查看引擎设置`
    }
    return '点击配置对话引擎'
  })()
  const startRename = (sess: SessionSummary): void => {
    setEditingId(sess.id)
    setEditingTitle(sess.title)
    setTimeout(() => renameInputRef.current?.select(), 10)
  }

  const commitRename = async (): Promise<void> => {
    if (!editingId) return
    const targetId = editingId
    const nextTitle = editingTitle.trim()
    setEditingId(null)
    if (nextTitle) {
      await renameSession(targetId, nextTitle)
    }
  }

  const renderSessionRow = (sess: SessionSummary, showFolderTag = false): React.ReactNode => {
    const isActive = sess.id === activeSession?.id
    const isLive = sess.status === 'streaming' || sess.status === 'executing_tools'
    const isEditing = editingId === sess.id
    const ws = workspaceMap.get(sess.workspaceId)

    return (
      <div
        key={sess.id}
        className="group relative lg-interactive flex items-center rounded-xl transition-colors hover:bg-white/70"
        style={{
          background: isActive ? 'var(--lg-content-surface)' : 'transparent',
          boxShadow: isActive ? 'var(--lg-shadow-xs)' : undefined
        }}
      >
        {isActive && (
          <span
            aria-hidden="true"
            className="absolute left-0 top-2 bottom-2 w-[3px] rounded-full"
            style={{ background: 'var(--lg-blue)' }}
          />
        )}

        {isEditing ? (
          <div className="flex-1 min-w-0 px-2.5 py-1.5">
            <input
              ref={renameInputRef}
              type="text"
              value={editingTitle}
              onChange={(e) => setEditingTitle(e.target.value)}
              onBlur={() => void commitRename()}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  void commitRename()
                } else if (e.key === 'Escape') {
                  setEditingId(null)
                }
              }}
              className="ea-focus w-full h-6 px-2 rounded-md border text-xs bg-white"
              style={{ borderColor: 'var(--lg-blue)', color: 'var(--lg-text-primary)' }}
            />
          </div>
        ) : (
          <button
            type="button"
            tabIndex={sidebarOpen ? 0 : -1}
            onClick={() => startTransition(() => { void selectSession(sess.id) })}
            onDoubleClick={() => startRename(sess)}
            className="ea-focus flex-1 min-w-0 text-left pl-3 pr-2 py-2 flex items-center justify-between gap-2 cursor-pointer"
          >
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex items-center gap-1.5 min-w-0">
                {isLive ? (
                  <span
                    className="w-1.5 h-1.5 rounded-full lg-pulse-dot shrink-0"
                    style={{ background: 'var(--lg-blue)' }}
                    title="正在执行中"
                  />
                ) : sess.pinned ? (
                  <PushPin
                    size={10}
                    weight="fill"
                    className="shrink-0"
                    style={{ color: 'var(--lg-blue)' }}
                    aria-hidden="true"
                  />
                ) : (
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{
                      background:
                        sess.engineType === 'antigravity-acp' || sess.engineType === 'codex-acp'
                          ? 'var(--lg-blue)'
                          : isActive
                            ? 'var(--lg-ink)'
                            : 'var(--lg-border-strong)'
                    }}
                    title={
                      sess.engineType === 'antigravity-acp'
                        ? 'Google 反重力引擎'
                        : sess.engineType === 'codex-acp'
                          ? 'Codex ACP 引擎'
                          : '自定义 API 引擎'
                    }
                  />
                )}
                <span
                  className="text-xs truncate"
                  style={{
                    fontWeight: isActive ? 600 : 400,
                    color: isActive ? 'var(--lg-text-primary)' : 'var(--lg-text-secondary)'
                  }}
                >
                  {sess.title}
                </span>
              </div>
              {showFolderTag && ws?.rootPath && (
                <div
                  className="flex items-center gap-1 text-[10px] truncate"
                  style={{ color: 'var(--lg-text-muted)' }}
                >
                  <FolderSimple size={10} className="shrink-0" aria-hidden="true" />
                  <span className="truncate">{ws.name}</span>
                </div>
              )}
            </div>

            <span
              className="text-[10px] shrink-0 group-hover:hidden ea-tabular"
              style={{ color: 'var(--lg-text-muted)' }}
            >
              {formatRelativeTime(sess.updatedAt)}
            </span>
          </button>
        )}

        {!isEditing && (
          <div className="hidden group-hover:flex items-center gap-0.5 pr-1.5 shrink-0">
            <button
              type="button"
              tabIndex={sidebarOpen ? 0 : -1}
              onClick={() => void togglePinSession(sess.id)}
              className="ea-focus p-1 rounded-md cursor-pointer hover:bg-zinc-200/70"
              style={{ color: sess.pinned ? 'var(--lg-blue)' : 'var(--lg-text-muted)' }}
              title={sess.pinned ? '取消置顶' : '置顶对话'}
              aria-label={sess.pinned ? '取消置顶' : '置顶对话'}
            >
              <PushPin size={11} weight={sess.pinned ? 'fill' : 'regular'} aria-hidden="true" />
            </button>
            <button
              type="button"
              tabIndex={sidebarOpen ? 0 : -1}
              onClick={() => startRename(sess)}
              className="ea-focus p-1 rounded-md cursor-pointer hover:bg-zinc-200/70"
              style={{ color: 'var(--lg-text-muted)' }}
              title="重命名对话"
              aria-label={`重命名 ${sess.title}`}
            >
              <PencilSimple size={11} aria-hidden="true" />
            </button>
            <button
              type="button"
              tabIndex={sidebarOpen ? 0 : -1}
              onClick={() => void deleteSession(sess.id)}
              className="ea-focus p-1 rounded-md cursor-pointer hover:bg-red-50 hover:text-red-600"
              style={{ color: 'var(--lg-text-muted)' }}
              title="删除对话"
              aria-label={`删除 ${sess.title}`}
            >
              <Trash size={11} aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    )
  }

  return (
    <aside
      aria-hidden={!sidebarOpen}
      className={`lg-island conversation-sidebar shrink-0 flex flex-col overflow-hidden select-none ${
        sidebarOpen
          ? 'w-[256px] border-r opacity-100 translate-x-0'
          : 'w-0 border-r-0 opacity-0 -translate-x-2 pointer-events-none'
      }`}
    >
      <div className="w-full flex-1 flex flex-col min-h-0">
        {/* Top Action Zone: Prominent New Chat + Quick Search */}
        <div className="px-3 pt-3 pb-2 space-y-2 shrink-0">
          <div className="sidebar-heading">会话记录 <kbd>Ctrl+N 新建</kbd></div>

          <div className="relative">
            <MagnifyingGlass
              size={13}
              className="pointer-events-none absolute left-2.5 top-2.5"
              style={{ color: 'var(--lg-text-muted)' }}
              aria-hidden="true"
            />
            <input
              type="text"
              tabIndex={sidebarOpen ? 0 : -1}
              value={sessionFilter}
              onChange={(e) => setSessionFilter(e.target.value)}
              placeholder="搜索历史对话..."
              className="ea-focus w-full h-8 pl-8 pr-12 rounded-lg text-xs bg-[var(--lg-content-subtle)] hover:bg-[var(--lg-content-pill)] focus:bg-[var(--lg-content-surface)] border border-transparent focus:border-zinc-300 transition-colors"
              style={{ color: 'var(--lg-text-primary)' }}
            />
            <button
              type="button"
              tabIndex={-1}
              onClick={() => setCmdkOpen(true)}
              className="ea-mono absolute right-1.5 top-1.5 px-1.5 py-0.5 rounded text-[10px] cursor-pointer hover:bg-white/80"
              style={{ color: 'var(--lg-text-muted)' }}
              title="打开全局命令面板 (Ctrl+K)"
            >
              Ctrl+K
            </button>
          </div>
        </div>

        {/* Conversations List — Maximum Vertical Breathing Room */}
        <div className="flex-1 overflow-y-auto ea-scroll px-2.5 pt-1.5 pb-2 space-y-3 min-h-0">
          <div className="px-2 flex items-center justify-between">
            <span className="text-[11px] font-medium" style={{ color: 'var(--lg-text-muted)' }}>
              {sidebarGroupMode === 'project' ? '按项目分组' : '按时间排序'}
            </span>
            <div className="flex items-center gap-1 text-[11px]">
              <button
                type="button"
                onClick={() => setSidebarGroupMode('project')}
                className="px-1.5 py-0.5 rounded cursor-pointer transition-colors"
                style={{
                  color: sidebarGroupMode === 'project' ? 'var(--lg-text-primary)' : 'var(--lg-text-muted)',
                  fontWeight: sidebarGroupMode === 'project' ? 600 : 400
                }}
              >
                项目
              </button>
              <span style={{ color: 'var(--lg-border-strong)' }}>/</span>
              <button
                type="button"
                onClick={() => setSidebarGroupMode('time')}
                className="px-1.5 py-0.5 rounded cursor-pointer transition-colors"
                style={{
                  color: sidebarGroupMode === 'time' ? 'var(--lg-text-primary)' : 'var(--lg-text-muted)',
                  fontWeight: sidebarGroupMode === 'time' ? 600 : 400
                }}
              >
                时间
              </button>
            </div>
          </div>

          {filteredSessions.length === 0 ? (
            <div className="px-3 py-8 text-center text-xs" style={{ color: 'var(--lg-text-muted)' }}>
              {sessionFilter.trim() ? '未找到相关对话' : '暂无历史对话'}
            </div>
          ) : sidebarGroupMode === 'project' ? (
            <div className="space-y-3">
              {projectGroups.map((pg) => (
                <div key={pg.wsId} className="space-y-0.5">
                  <div className="group px-2 py-1 flex items-center justify-between text-xs">
                    <span
                      className="flex items-center gap-1.5 min-w-0 font-medium"
                      style={{ color: 'var(--lg-text-secondary)' }}
                    >
                      <FolderSimple
                        size={13}
                        className="shrink-0"
                        style={{ color: pg.hasFolder ? 'var(--lg-blue)' : 'var(--lg-text-muted)' }}
                        aria-hidden="true"
                      />
                      <span className="truncate">{pg.name}</span>
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      <span className="text-[10px] ea-tabular" style={{ color: 'var(--lg-text-muted)' }}>
                        {pg.items.length}
                      </span>
                      <button
                        type="button"
                        onClick={() => void createNewSession(undefined, pg.wsId)}
                        className="opacity-0 group-hover:opacity-100 p-0.5 rounded hover:bg-zinc-200/70 cursor-pointer transition-opacity"
                        style={{ color: 'var(--lg-text-muted)' }}
                        title={`在「${pg.name}」下新建对话`}
                      >
                        <Plus size={11} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                  <div className="space-y-0.5">
                    {pg.items.map((item) => renderSessionRow(item, false))}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-3">
              {timeGroups.map((g) => (
                <div key={g.key} className="space-y-0.5">
                  <div
                    className="px-2 pb-1 text-[11px] font-medium"
                    style={{ color: 'var(--lg-text-muted)' }}
                  >
                    {g.label ?? (g.i18nKey ? t(g.i18nKey) : g.key)}
                  </div>
                  <div className="space-y-0.5">
                    {g.items.map((item) => renderSessionRow(item, true))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Quota & Footer Bar */}
        <div
          className="px-2.5 pt-1.5 pb-1 border-t space-y-0.5 shrink-0"
          style={{ borderColor: 'var(--lg-border-hairline)' }}
        >
          <QuotaPopoverButton mode="antigravity" tabIndex={sidebarOpen ? 0 : -1} />
          <QuotaPopoverButton mode="codex" tabIndex={sidebarOpen ? 0 : -1} />
          {activeSession?.engineType === 'third-party-api' && (
            <QuotaPopoverButton mode="api" tabIndex={sidebarOpen ? 0 : -1} />
          )}
        </div>

        <div className="px-3 py-2 flex items-center justify-end text-xs shrink-0">
          <button
            type="button"
            tabIndex={sidebarOpen ? 0 : -1}
            onClick={() => setSettingsOpen(true, 'acp')}
            className="ea-focus lg-interactive px-2 py-1 -mr-1 rounded-lg flex items-center gap-1.5 text-[11px] cursor-pointer hover:bg-zinc-200/50 ea-tabular"
            style={{ color: 'var(--lg-text-muted)' }}
            title={acpStatusTitle}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                anyAcpConnecting ? 'lg-pulse-dot' : ''
              }`}
              style={{
                background: anyAcpConnected
                  ? 'var(--lg-blue)'
                  : acpReady
                    ? 'var(--lg-text-primary)'
                    : 'var(--lg-border-strong)'
              }}
            />
            <span>v{appVersion}</span>
          </button>
        </div>
      </div>
    </aside>
  )
}
