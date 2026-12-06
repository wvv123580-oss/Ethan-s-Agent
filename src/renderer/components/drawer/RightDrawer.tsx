import { useShallow } from 'zustand/react/shallow'
import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowClockwise,
  ArrowSquareOut,
  At,
  CaretRight,
  Check,
  Code,
  Copy,
  Eye,
  File,
  FileCode,
  Folder,
  FolderOpen,
  Image as ImageIcon,
  MagnifyingGlass,
  Play,
  Stop,
  TerminalWindow,
  Trash,
  X
} from '@phosphor-icons/react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { WorkspaceFileEntry } from '../../../shared/types/workspace'
import { useAppStore, type DrawerTab } from '../../stores/appStore'
import { detectLangFromPath, highlightCode } from '../../utils/highlight'
import { isPreviewableFilePath, PREVIEWABLE_IMAGE_EXTS } from '../../utils/preview-paths'
import { AnsiText } from '../chat/AnsiText'

export { isPreviewableFilePath }

function toLocalFileUrl(fullPath: string): string {
  const normalized = fullPath.replace(/\\/g, '/')
  const encoded = normalized
    .split('/')
    .map((seg, i) => (i === 0 && /^[A-Za-z]:$/.test(seg) ? seg : encodeURIComponent(seg)))
    .join('/')
  return normalized.startsWith('/') ? `file://${encoded}` : `file:///${encoded}`
}

function injectHtmlBaseHref(html: string, fullPath: string): string {
  const normalized = fullPath.replace(/\\/g, '/')
  const dirPath = normalized.slice(0, normalized.lastIndexOf('/') + 1)
  const baseHref = toLocalFileUrl(dirPath)
  const baseTag = `<base href="${baseHref}">`
  if (/<head[\s>]/i.test(html)) {
    return html.replace(/<head([^>]*)>/i, `<head$1>${baseTag}`)
  }
  return `${baseTag}${html}`
}

function filterFileTree(entries: WorkspaceFileEntry[], query: string): WorkspaceFileEntry[] {
  const q = query.trim().toLowerCase()
  if (!q) return entries
  const out: WorkspaceFileEntry[] = []
  for (const e of entries) {
    if (e.isDirectory) {
      const matchedChildren = filterFileTree(e.children ?? [], q)
      if (e.name.toLowerCase().includes(q) || matchedChildren.length > 0) {
        out.push({ ...e, children: matchedChildren })
      }
    } else if (e.name.toLowerCase().includes(q) || e.relativePath.toLowerCase().includes(q)) {
      out.push(e)
    }
  }
  return out
}

function formatBytes(bytes?: number): string {
  if (typeof bytes !== 'number' || bytes < 0) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

const FileTreeNode: React.FC<{
  entry: WorkspaceFileEntry
  depth: number
  selectedPath: string | null
  forceExpand: boolean
  tabIndex: number
  onOpenFile: (relPath: string) => void
  onInsertFileRef: (relPath: string) => void
}> = ({
  entry,
  depth,
  selectedPath,
  forceExpand,
  tabIndex,
  onOpenFile,
  onInsertFileRef
}) => {
  const [open, setOpen] = useState(depth < 1)
  const [hasOpened, setHasOpened] = useState(depth < 1)
  const isExpanded = forceExpand || open
  const isSelected = selectedPath === entry.relativePath
  const ext = entry.name.includes('.') ? `.${entry.name.split('.').pop()?.toLowerCase()}` : ''
  const isImg = PREVIEWABLE_IMAGE_EXTS.has(ext)

  if (entry.isDirectory) {
    return (
      <div>
        <button
          type="button"
          tabIndex={tabIndex}
          onClick={() => {
            if (!hasOpened) setHasOpened(true)
            setOpen(!open)
          }}
          aria-expanded={isExpanded}
          className="ea-focus lg-interactive w-full text-left py-1.5 pr-2 rounded-lg flex items-center gap-1.5 cursor-pointer hover:bg-slate-100/80"
          style={{ paddingLeft: `${depth * 14 + 8}px`, color: 'var(--lg-text-secondary)' }}
        >
          <CaretRight
            size={11}
            className={`transition-transform duration-200 ease-out shrink-0 ${isExpanded ? 'rotate-90' : ''}`}
            aria-hidden="true"
          />
          <Folder size={13} className="shrink-0" style={{ color: '#64748B' }} aria-hidden="true" />
          <span className="truncate font-medium">{entry.name}</span>
        </button>
        {(hasOpened || isExpanded) && (
          <div className="lg-accordion" data-open={isExpanded}>
            <div className="lg-accordion-inner">
              {entry.children?.map((child) => (
                <FileTreeNode
                  key={child.relativePath}
                  entry={child}
                  depth={depth + 1}
                  selectedPath={selectedPath}
                  forceExpand={forceExpand}
                  tabIndex={tabIndex}
                  onOpenFile={onOpenFile}
                  onInsertFileRef={onInsertFileRef}
                />
              ))}
            </div>
          </div>
        )}
      </div>
    )
  }

  return (
    <div
      className="group flex items-center gap-1 rounded-lg pr-1 transition-colors hover:bg-slate-100/80"
      style={{ background: isSelected ? 'var(--lg-blue-soft)' : undefined }}
    >
      <button
        type="button"
        tabIndex={tabIndex}
        onClick={() => onOpenFile(entry.relativePath)}
        className="ea-focus flex-1 min-w-0 text-left py-1.5 flex items-center gap-1.5 cursor-pointer"
        style={{
          paddingLeft: `${depth * 14 + 22}px`,
          color: isSelected ? 'var(--lg-blue)' : 'var(--lg-text-primary)'
        }}
        title={isPreviewableFilePath(entry.relativePath) ? `在预览器打开 ${entry.relativePath}` : `用系统程序打开 ${entry.relativePath}`}
      >
        {isImg ? (
          <ImageIcon size={13} className="shrink-0" style={{ color: 'var(--lg-blue)' }} aria-hidden="true" />
        ) : (
          <File
            size={13}
            className="shrink-0"
            style={{ color: isSelected ? 'var(--lg-blue)' : '#94A3B8' }}
            aria-hidden="true"
          />
        )}
        <span className="truncate">{entry.name}</span>
      </button>
      <button
        type="button"
        tabIndex={tabIndex}
        onClick={() => onInsertFileRef(entry.relativePath)}
        className="ea-focus opacity-0 group-hover:opacity-100 p-1 rounded-md hover:bg-white cursor-pointer transition-opacity shrink-0"
        style={{ color: 'var(--lg-text-muted)' }}
        title={`将 @${entry.relativePath} 引用到输入框`}
        aria-label={`引用 ${entry.name}`}
      >
        <At size={11} aria-hidden="true" />
      </button>
    </div>
  )
}

export const RightDrawer: React.FC = () => {
  const {
    drawerOpen,
    drawerTab,
    drawerWidth,
    workspaces,
    activeWorkspaceId,
    workspaceFiles,
    commandLogs,
    selectedFilePreviewPath,
    previewTarget,
    setDrawerOpen,
    setDrawerTab,
    setDrawerWidth,
    openFilePreview,
    refreshWorkspaceFiles,
    bindFolderToActiveSession,
    runQuickCommand,
    stopQuickCommand,
    clearCommandLogs,
    queueComposerFileRef,
    showToast,
    workspaceChangeRevision
  } = useAppStore(useShallow((state) => ({
    drawerOpen: state.drawerOpen,
    drawerTab: state.drawerTab,
    drawerWidth: state.drawerWidth,
    workspaces: state.workspaces,
    activeWorkspaceId: state.activeWorkspaceId,
    workspaceFiles: state.workspaceFiles,
    commandLogs: state.commandLogs,
    selectedFilePreviewPath: state.selectedFilePreviewPath,
    previewTarget: state.previewTarget,
    setDrawerOpen: state.setDrawerOpen,
    setDrawerTab: state.setDrawerTab,
    setDrawerWidth: state.setDrawerWidth,
    openFilePreview: state.openFilePreview,
    refreshWorkspaceFiles: state.refreshWorkspaceFiles,
    bindFolderToActiveSession: state.bindFolderToActiveSession,
    runQuickCommand: state.runQuickCommand,
    stopQuickCommand: state.stopQuickCommand,
    clearCommandLogs: state.clearCommandLogs,
    queueComposerFileRef: state.queueComposerFileRef,
    showToast: state.showToast,
    workspaceChangeRevision: state.workspaceChangeRevision
  })))

  const [fileFilter, setFileFilter] = useState('')
  const [quickCmd, setQuickCmd] = useState('')
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [iframeKey, setIframeKey] = useState(0)
  const [autoRefreshPreview, setAutoRefreshPreview] = useState(true)
  const [htmlViewMode, setHtmlViewMode] = useState<'render' | 'source'>('render')
  const [fitDesktopViewport, setFitDesktopViewport] = useState(true)
  const [previewViewportWidth, setPreviewViewportWidth] = useState(420)
  const previewContainerRef = useRef<HTMLDivElement>(null)
  const [resizing, setResizing] = useState(false)
  const [filePreview, setFilePreview] = useState<{
    loading: boolean
    content?: string
    dataUrl?: string
    isImage?: boolean
    size?: number
    truncated?: boolean
    fullPath?: string
    previewUrl?: string
    error?: string
  }>({ loading: false })

  const activeWs = workspaces.find((w) => w.id === activeWorkspaceId)
  const resizeOriginRef = useRef<{ startX: number; startWidth: number } | null>(null)
  const tabIndex = drawerOpen ? 0 : -1

  const filteredFiles = useMemo(
    () => filterFileTree(workspaceFiles, fileFilter),
    [workspaceFiles, fileFilter]
  )

  const previewFilePath = previewTarget?.kind === 'file' ? previewTarget.filePath ?? null : null
  const previewUrl = previewTarget?.kind === 'url' ? previewTarget.url : undefined
  const isLoopbackPreview = Boolean(previewUrl && /^http:\/\/127\.0\.0\.1(?::\d+)?\//i.test(previewUrl))
  const [webReader, setWebReader] = useState<{ loading: boolean; markdown?: string; error?: string }>({ loading: false })
  useEffect(() => {
    if (!previewUrl || isLoopbackPreview) return
    let cancelled = false
    setWebReader({ loading: true })
    void window.api.web.fetchPreview(previewUrl).then(result => {
      if (!cancelled) setWebReader({ loading: false, markdown: result.preview?.markdown, error: result.ok ? undefined : result.error })
    }).catch(error => {
      if (!cancelled) setWebReader({ loading: false, error: error instanceof Error ? error.message : String(error) })
    })
    return () => { cancelled = true }
  }, [previewUrl, isLoopbackPreview, iframeKey])
  const isHtmlFile = Boolean(previewFilePath && /\.html?$/i.test(previewFilePath))
  const isMarkdownFile = Boolean(previewFilePath && /\.(md|markdown)$/i.test(previewFilePath))

  useEffect(() => {
    setHtmlViewMode('render')
    if (!previewFilePath || !activeWs?.rootPath) {
      setFilePreview({ loading: false })
      return
    }
    let cancelled = false
    setFilePreview({ loading: true })
    void window.api.workspace.readFile(activeWorkspaceId, previewFilePath).then((res) => {
      if (cancelled) return
      setFilePreview({
        loading: false,
        content: res.content,
        dataUrl: res.dataUrl,
        isImage: res.isImage,
        size: res.size,
        truncated: res.truncated,
        fullPath: res.fullPath,
        previewUrl: res.previewUrl,
        error: res.ok ? undefined : res.error
      })
      setIframeKey((k) => k + 1)
    }).catch((error) => {
      if (!cancelled) setFilePreview({ loading: false, error: error instanceof Error ? error.message : String(error) })
    })
    return () => {
      cancelled = true
    }
  }, [previewFilePath, activeWorkspaceId, activeWs?.rootPath, autoRefreshPreview ? workspaceChangeRevision : 0])

  const highlightedFileHtml = useMemo(() => {
    if (!filePreview.content || !previewFilePath || isMarkdownFile) return ''
    return highlightCode(filePreview.content, detectLangFromPath(previewFilePath))
  }, [filePreview.content, previewFilePath, isMarkdownFile])

  useEffect(() => {
    const el = previewContainerRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const update = (): void => {
      if (el.clientWidth > 0) setPreviewViewportWidth(el.clientWidth)
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [drawerTab, drawerOpen, previewTarget])

  useEffect(() => {
    if (!resizing) return
    const onMove = (e: MouseEvent): void => {
      if (!resizeOriginRef.current) return
      const delta = resizeOriginRef.current.startX - e.clientX
      setDrawerWidth(resizeOriginRef.current.startWidth + delta)
    }
    const onUp = (): void => {
      setResizing(false)
      resizeOriginRef.current = null
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
  }, [resizing, setDrawerWidth])

  const handleCopyText = (id: string, text: string): void => {
    void navigator.clipboard.writeText(text)
    setCopiedId(id)
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1400)
  }

  const handleOpenWorkspaceFile = (relPath: string): void => {
    if (isPreviewableFilePath(relPath)) {
      openFilePreview(relPath)
    } else {
      void window.api.shell.openPath(relPath, { workspaceId: activeWorkspaceId }).then((res) => {
        if (!res.ok) showToast(res.error || '无法打开该文件', 2600)
      })
    }
  }

  const handleQuickCmdSubmit = (e: React.FormEvent): void => {
    e.preventDefault()
    const cmd = quickCmd.trim()
    if (!cmd) return
    setQuickCmd('')
    void runQuickCommand(cmd)
  }

  const tabs: Array<{ id: DrawerTab; label: string; Icon: React.ComponentType<{ size?: number; className?: string }> }> = [
    { id: 'files', label: '文件', Icon: FolderOpen },
    { id: 'terminal', label: '命令', Icon: TerminalWindow },
    { id: 'preview', label: '预览器', Icon: Eye }
  ]
  const activeTabIndex = Math.max(0, tabs.findIndex((t) => t.id === drawerTab))

  return (
    <aside
      aria-label="工作区侧栏"
      aria-hidden={!drawerOpen}
      data-open={drawerOpen}
      data-resizing={resizing}
      className="workspace-drawer shrink-0 flex flex-col overflow-hidden relative select-none"
      style={{ '--inspector-width': `${drawerWidth}px` } as React.CSSProperties}
    >
      {/* Left Resize Handle */}
      {drawerOpen && (
        <div
          onMouseDown={(e) => {
            resizeOriginRef.current = { startX: e.clientX, startWidth: drawerWidth }
            setResizing(true)
          }}
          className="absolute left-0 top-0 bottom-0 w-1.5 cursor-col-resize z-20 hover:bg-blue-500/20 transition-colors"
          title="拖拽调整右侧栏宽度"
        />
      )}

      <div className="workspace-drawer-content flex-1 flex flex-col min-h-0">
        {/* Header + 3-Tab Segmented Switcher */}
        <div
          className="px-3 py-2.5 border-b flex items-center gap-2 shrink-0"
          style={{ borderColor: 'var(--lg-border-hairline)' }}
        >
          <div
            className="relative flex-1 grid grid-cols-3 p-0.5 rounded-md border"
            style={{ background: 'var(--lg-content-subtle)', borderColor: 'var(--lg-border-hairline)' }}
            role="tablist"
            aria-label="右侧栏页签"
          >
            <div
              className="lg-tab-pill absolute top-0.5 bottom-0.5 left-0.5 rounded-md bg-[var(--lg-content-surface)] pointer-events-none"
              style={{
                width: 'calc((100% - 4px) / 3)',
                transform: `translateX(${activeTabIndex * 100}%)`
              }}
            />
            {tabs.map(({ id, label, Icon }) => {
              const active = drawerTab === id
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  tabIndex={tabIndex}
                  aria-selected={active}
                  onClick={() => setDrawerTab(id)}
                  className="relative z-10 h-7 rounded-md flex items-center justify-center gap-1.5 text-xs font-medium cursor-pointer transition-colors"
                  style={{ color: active ? 'var(--lg-blue)' : 'var(--lg-text-secondary)' }}
                >
                  <Icon size={13} />
                  <span>{label}</span>
                </button>
              )
            })}
          </div>

          <button
            type="button"
            tabIndex={tabIndex}
            onClick={() => setDrawerOpen(false)}
            className="ea-focus w-7 h-7 rounded-md flex items-center justify-center hover:bg-slate-200/70 cursor-pointer shrink-0"
            style={{ color: 'var(--lg-text-muted)' }}
            title="收起右侧栏 (Ctrl+\)"
            aria-label="收起右侧栏"
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-white">
          {/* TAB 1: FILES */}
          {drawerTab === 'files' && (
            <div key="tab-files" className="drawer-tab-panel flex-1 flex flex-col min-h-0">
              {!activeWs?.rootPath ? (
                <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-3">
                  <div
                    className="w-11 h-11 rounded-2xl flex items-center justify-center"
                    style={{ background: 'var(--lg-blue-soft)', color: 'var(--lg-blue)' }}
                  >
                    <FolderOpen size={20} aria-hidden="true" />
                  </div>
                  <div className="space-y-1">
                    <div className="text-xs font-semibold" style={{ color: 'var(--lg-text-primary)' }}>
                      当前对话尚未绑定文件夹
                    </div>
                    <p className="text-[11px] leading-relaxed" style={{ color: 'var(--lg-text-muted)' }}>
                      绑定本地目录后即可浏览文件、点击预览代码图片，或一键引用到对话。
                    </p>
                  </div>
                  <button
                    type="button"
                    tabIndex={tabIndex}
                    onClick={() => void bindFolderToActiveSession()}
                    className="ea-focus lg-blue-btn h-8 px-3.5 rounded-md text-xs font-medium cursor-pointer"
                  >
                    绑定本地文件夹
                  </button>
                </div>
              ) : (
                <>
                  <div
                    className="px-3 py-2 border-b flex items-center gap-1.5 shrink-0"
                    style={{ borderColor: 'var(--lg-border-hairline)' }}
                  >
                    <div className="relative flex-1 min-w-0">
                      <MagnifyingGlass
                        size={12}
                        className="pointer-events-none absolute left-2.5 top-2"
                        style={{ color: 'var(--lg-text-muted)' }}
                        aria-hidden="true"
                      />
                      <input
                        type="text"
                        tabIndex={tabIndex}
                        value={fileFilter}
                        onChange={(e) => setFileFilter(e.target.value)}
                        placeholder={`筛选 ${activeWs.name} 内文件…`}
                        className="ea-focus w-full h-7 pl-7 pr-2 rounded-lg border text-xs bg-slate-50/70"
                        style={{ borderColor: 'var(--lg-border-hairline)', color: 'var(--lg-text-primary)' }}
                      />
                    </div>
                    <button
                      type="button"
                      tabIndex={tabIndex}
                      onClick={() => void refreshWorkspaceFiles()}
                      className="ea-focus w-7 h-7 rounded-lg flex items-center justify-center hover:bg-slate-100 cursor-pointer shrink-0"
                      style={{ color: 'var(--lg-text-muted)' }}
                      title="刷新文件树"
                      aria-label="刷新文件树"
                    >
                      <ArrowClockwise size={13} aria-hidden="true" />
                    </button>
                  </div>

                  <div className="flex-1 overflow-y-auto ea-scroll p-2 text-xs select-text">
                    {filteredFiles.length === 0 ? (
                      <div className="py-10 text-center text-xs" style={{ color: 'var(--lg-text-muted)' }}>
                        没有匹配的文件
                      </div>
                    ) : (
                      filteredFiles.map((entry) => (
                        <FileTreeNode
                          key={entry.relativePath}
                          entry={entry}
                          depth={0}
                          selectedPath={selectedFilePreviewPath}
                          forceExpand={Boolean(fileFilter.trim())}
                          tabIndex={tabIndex}
                          onOpenFile={handleOpenWorkspaceFile}
                          onInsertFileRef={(rel) => {
                            queueComposerFileRef(rel)
                            showToast(`已引用 @${rel}`, 1800)
                          }}
                        />
                      ))
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {/* TAB 2: TERMINAL / COMMANDS */}
          {drawerTab === 'terminal' && (
            <div key="tab-terminal" className="drawer-tab-panel flex-1 flex flex-col min-h-0">
              <form
                onSubmit={handleQuickCmdSubmit}
                className="p-2.5 border-b flex items-center gap-1.5 shrink-0"
                style={{ borderColor: 'var(--lg-border-hairline)' }}
              >
                <input
                  type="text"
                  tabIndex={tabIndex}
                  value={quickCmd}
                  onChange={(e) => setQuickCmd(e.target.value)}
                  placeholder="在当前工作区执行命令（实时输出，无超时限制）…"
                  className="ea-focus ea-mono flex-1 h-8 px-2.5 rounded-lg border text-xs bg-slate-50/70"
                  style={{ borderColor: 'var(--lg-border-hairline)', color: 'var(--lg-text-primary)' }}
                />
                <button
                  type="submit"
                  tabIndex={tabIndex}
                  disabled={!quickCmd.trim()}
                  className="ea-focus lg-blue-btn h-8 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-45 shrink-0"
                >
                  <Play size={11} weight="fill" aria-hidden="true" />
                  <span>运行</span>
                </button>
                {commandLogs.length > 0 && (
                  <button
                    type="button"
                    tabIndex={tabIndex}
                    onClick={clearCommandLogs}
                    className="ea-focus w-8 h-8 rounded-lg flex items-center justify-center hover:bg-slate-100 cursor-pointer shrink-0"
                    style={{ color: 'var(--lg-text-muted)' }}
                    title="清空运行记录"
                    aria-label="清空运行记录"
                  >
                    <Trash size={13} aria-hidden="true" />
                  </button>
                )}
              </form>

              <div className="flex-1 overflow-y-auto ea-scroll p-3 space-y-2.5 select-text">
                {commandLogs.length === 0 ? (
                  <div className="py-12 text-center text-xs" style={{ color: 'var(--lg-text-muted)' }}>
                    暂无命令运行记录，可在上方输入命令或等待助手执行。
                  </div>
                ) : (
                  commandLogs.map((log) => (
                    <div
                      key={log.id}
                      className="rounded-xl border overflow-hidden"
                      style={{
                        borderColor: log.running ? 'var(--lg-border-blue)' : 'var(--lg-border-hairline)',
                        background: '#F8FAFD'
                      }}
                    >
                      <div
                        className="px-2.5 py-1.5 border-b flex items-center justify-between gap-2 text-[11px]"
                        style={{ borderColor: 'var(--lg-border-hairline)' }}
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          {log.running && (
                            <span
                              className="w-1.5 h-1.5 rounded-full lg-pulse-dot shrink-0"
                              style={{ background: 'var(--lg-blue)' }}
                              title="正在运行"
                            />
                          )}
                          <span className="ea-mono font-medium truncate" style={{ color: 'var(--lg-text-primary)' }}>
                            $ {log.command}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {log.running ? (
                            <button
                              type="button"
                              tabIndex={tabIndex}
                              onClick={() => void stopQuickCommand(log.id)}
                              className="ea-focus px-2 py-0.5 rounded-md inline-flex items-center gap-1 text-[11px] font-medium cursor-pointer"
                              style={{ background: 'var(--lg-danger-soft)', color: 'var(--lg-danger)' }}
                              title="中断当前命令与子进程"
                            >
                              <Stop size={10} weight="fill" aria-hidden="true" />
                              <span>中断</span>
                            </button>
                          ) : (
                            <>
                              {log.aborted && (
                                <span style={{ color: 'var(--lg-warning)' }}>已中断</span>
                              )}
                              {typeof log.durationMs === 'number' && (
                                <span className="ea-tabular" style={{ color: 'var(--lg-text-muted)' }}>
                                  {log.durationMs >= 1000
                                    ? `${(log.durationMs / 1000).toFixed(1)}s`
                                    : `${log.durationMs}ms`}
                                </span>
                              )}
                            </>
                          )}
                          <button
                            type="button"
                            tabIndex={tabIndex}
                            onClick={() => handleCopyText(log.id, log.output)}
                            className="p-1 rounded hover:bg-white cursor-pointer"
                            style={{ color: copiedId === log.id ? 'var(--lg-blue)' : 'var(--lg-text-muted)' }}
                            title="复制输出"
                          >
                            {copiedId === log.id ? <Check size={11} /> : <Copy size={11} />}
                          </button>
                        </div>
                      </div>
                      <pre className="p-2.5 text-[11px] ea-mono overflow-x-auto ea-scroll max-h-72 whitespace-pre-wrap break-words leading-relaxed bg-white">
                        <AnsiText
                          text={log.output || (log.running ? '正在执行，等待输出…' : '(无输出)')}
                        />
                      </pre>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* TAB 3: UNIFIED SMART PREVIEWER */}
          {drawerTab === 'preview' && (
            <div key="tab-preview" className="drawer-tab-panel flex-1 flex flex-col min-h-0">
              {!previewTarget ? (
                <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-2.5">
                  <div
                    className="w-11 h-11 rounded-2xl flex items-center justify-center"
                    style={{ background: 'var(--lg-blue-soft)', color: 'var(--lg-blue)' }}
                  >
                    <Eye size={20} aria-hidden="true" />
                  </div>
                  <div className="text-xs font-semibold" style={{ color: 'var(--lg-text-primary)' }}>
                    预览器就绪
                  </div>
                  <p className="text-[11px] leading-relaxed max-w-[230px]" style={{ color: 'var(--lg-text-muted)' }}>
                    点击聊天中的蓝色网页链接、图片、HTML 或代码文件将直接在此预览；可执行文件与文档会自动调用系统程序打开。
                  </p>
                </div>
              ) : previewTarget.kind === 'url' && previewTarget.url ? (
                <>
                  <div
                    className="px-3 py-2 border-b flex items-center justify-between gap-2 shrink-0"
                    style={{ borderColor: 'var(--lg-border-hairline)', background: '#F8FAFD' }}
                  >
                    <span
                      className="text-xs font-medium truncate ea-mono"
                      style={{ color: 'var(--lg-text-primary)' }}
                      title={previewTarget.url}
                    >
                      {previewTarget.url}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        tabIndex={tabIndex}
                        onClick={() => setIframeKey((k) => k + 1)}
                        className="ea-focus p-1.5 rounded-lg hover:bg-white cursor-pointer"
                        style={{ color: 'var(--lg-text-muted)' }}
                        title="刷新页面"
                      >
                        <ArrowClockwise size={13} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        tabIndex={tabIndex}
                        onClick={() => void window.api.shell.openExternal(previewTarget.url!)}
                        className="ea-focus px-2 py-1 rounded-lg hover:bg-white inline-flex items-center gap-1 text-[11px] font-medium cursor-pointer"
                        style={{ color: 'var(--lg-blue)' }}
                        title="在系统默认浏览器中打开"
                      >
                        <ArrowSquareOut size={12} aria-hidden="true" />
                        <span>浏览器</span>
                      </button>
                    </div>
                  </div>
                  {isLoopbackPreview ? <iframe
                    key={`${previewTarget.url}_${iframeKey}`}
                    src={previewTarget.url}
                    title={previewTarget.title}
                    sandbox="allow-scripts allow-forms"
                    className="flex-1 w-full border-0 bg-white"
                  /> : <div className="flex-1 overflow-auto ea-scroll p-4 ea-markdown">
                    <p className="text-xs" style={{ color: 'var(--lg-text-muted)' }}>网页正文预览 · 完整交互请点击「浏览器」</p>
                    {webReader.loading ? '正在读取网页…' : webReader.error ? <p role="alert">{webReader.error}</p> : <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ a: ({ href, children }) => <a href={href} onClick={event => { event.preventDefault(); if (href) void window.api.shell.openExternal(href) }}>{children}</a> }}>{webReader.markdown ?? '未提取到可读正文'}</ReactMarkdown>}
                  </div>}
                </>
              ) : (
                <>
                  <div
                    className="px-3 py-2 border-b flex items-center justify-between gap-2 shrink-0"
                    style={{ borderColor: 'var(--lg-border-hairline)', background: '#F8FAFD' }}
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      {filePreview.isImage ? (
                        <ImageIcon size={13} style={{ color: 'var(--lg-blue)' }} className="shrink-0" />
                      ) : (
                        <FileCode size={13} style={{ color: 'var(--lg-blue)' }} className="shrink-0" />
                      )}
                      <span
                        className="text-xs font-medium truncate"
                        style={{ color: 'var(--lg-text-primary)' }}
                        title={previewFilePath ?? ''}
                      >
                        {previewTarget.title}
                      </span>
                      {filePreview.size !== undefined && (
                        <span className="text-[10px] shrink-0 ea-tabular" style={{ color: 'var(--lg-text-muted)' }}>
                          {formatBytes(filePreview.size)}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        tabIndex={tabIndex}
                        onClick={() => setAutoRefreshPreview((v) => !v)}
                        className="ea-focus px-2 py-1 rounded-lg hover:bg-white inline-flex items-center gap-1 text-[11px] font-medium cursor-pointer"
                        style={{ color: autoRefreshPreview ? 'var(--lg-blue)' : 'var(--lg-text-muted)' }}
                        title="文件改动后自动刷新预览"
                      >
                        <ArrowClockwise size={11} aria-hidden="true" />
                        <span>{autoRefreshPreview ? '自动刷新' : '手动'}</span>
                      </button>
                      {isHtmlFile && filePreview.content && (
                        <>
                          {htmlViewMode === 'render' && (
                            <button
                              type="button"
                              tabIndex={tabIndex}
                              onClick={() => setFitDesktopViewport((v) => !v)}
                              className="ea-focus px-2 py-1 rounded-lg hover:bg-white text-[11px] font-medium cursor-pointer"
                              style={{ color: fitDesktopViewport ? 'var(--lg-blue)' : 'var(--lg-text-secondary)' }}
                              title="切换桌面宽屏等比缩放与 1:1 原始宽度"
                            >
                              {fitDesktopViewport ? '适配' : '1:1'}
                            </button>
                          )}
                          <button
                            type="button"
                            tabIndex={tabIndex}
                            onClick={() => setHtmlViewMode((m) => (m === 'render' ? 'source' : 'render'))}
                            className="ea-focus px-2 py-1 rounded-lg hover:bg-white inline-flex items-center gap-1 text-[11px] font-medium cursor-pointer"
                            style={{ color: 'var(--lg-text-secondary)' }}
                          >
                            {htmlViewMode === 'render' ? <Code size={12} /> : <Eye size={12} />}
                            <span>{htmlViewMode === 'render' ? '源码' : '渲染'}</span>
                          </button>
                        </>
                      )}
                      {filePreview.content && (
                        <button
                          type="button"
                          tabIndex={tabIndex}
                          onClick={() => handleCopyText('preview_file', filePreview.content!)}
                          className="ea-focus p-1.5 rounded-lg hover:bg-white cursor-pointer"
                          style={{ color: copiedId === 'preview_file' ? 'var(--lg-blue)' : 'var(--lg-text-muted)' }}
                          title="复制内容"
                        >
                          {copiedId === 'preview_file' ? <Check size={12} /> : <Copy size={12} />}
                        </button>
                      )}
                      {previewFilePath && (
                        <button
                          type="button"
                          tabIndex={tabIndex}
                          onClick={() =>
                            void window.api.shell.openPath(previewFilePath, {
                              workspaceId: activeWorkspaceId
                            })
                          }
                          className="ea-focus px-2 py-1 rounded-lg hover:bg-white inline-flex items-center gap-1 text-[11px] font-medium cursor-pointer"
                          style={{ color: 'var(--lg-blue)' }}
                          title="用系统默认程序打开"
                        >
                          <ArrowSquareOut size={12} aria-hidden="true" />
                          <span>打开</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {filePreview.loading ? (
                    <div className="flex-1 flex items-center justify-center text-xs" style={{ color: 'var(--lg-text-muted)' }}>
                      正在加载预览…
                    </div>
                  ) : filePreview.error ? (
                    <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-3">
                      <p className="text-xs leading-relaxed" style={{ color: 'var(--lg-text-secondary)' }}>
                        {filePreview.error}
                      </p>
                      {previewFilePath && (
                        <button
                          type="button"
                          tabIndex={tabIndex}
                          onClick={() =>
                            void window.api.shell.openPath(previewFilePath, {
                              workspaceId: activeWorkspaceId
                            })
                          }
                          className="ea-focus lg-blue-btn h-8 px-3.5 rounded-md text-xs font-medium cursor-pointer"
                        >
                          使用系统程序打开
                        </button>
                      )}
                    </div>
                  ) : filePreview.isImage && filePreview.dataUrl ? (
                    <div className="flex-1 overflow-auto ea-scroll p-4 flex items-center justify-center bg-slate-50/70">
                      <img
                        src={filePreview.dataUrl}
                        alt={previewTarget.title}
                        className="max-w-full max-h-full object-contain rounded-xl border bg-[var(--lg-content-surface)]"
                        style={{ borderColor: 'var(--lg-border-hairline)' }}
                      />
                    </div>
                  ) : isHtmlFile && htmlViewMode === 'render' && (filePreview.content || filePreview.fullPath) ? (
                    (() => {
                      const desktopW = 1280
                      const scale = fitDesktopViewport
                        ? Math.min(1, Math.max(0.25, previewViewportWidth / desktopW))
                        : 1
                      return (
                        <div ref={previewContainerRef} className="flex-1 w-full h-full overflow-hidden bg-white relative">
                          <iframe
                            key={`${previewFilePath}_${iframeKey}`}
                            src={filePreview.previewUrl}
                            srcDoc={
                              !filePreview.previewUrl && filePreview.content
                                ? filePreview.fullPath
                                  ? injectHtmlBaseHref(filePreview.content, filePreview.fullPath)
                                  : filePreview.content
                                : undefined
                            }
                            title={previewTarget.title}
                            sandbox="allow-scripts allow-forms"
                            className="border-0 bg-white block"
                            style={
                              scale < 1
                                ? {
                                    width: `${desktopW}px`,
                                    height: `${Math.round(100 / scale)}%`,
                                    transform: `scale(${scale})`,
                                    transformOrigin: 'top left'
                                  }
                                : { width: '100%', height: '100%' }
                            }
                          />
                        </div>
                      )
                    })()
                  ) : isMarkdownFile && filePreview.content ? (
                    <div className="flex-1 overflow-y-auto ea-scroll p-4 text-xs ea-markdown select-text">
                      <ReactMarkdown remarkPlugins={[remarkGfm]}>{filePreview.content}</ReactMarkdown>
                    </div>
                  ) : (
                    <div className="flex-1 overflow-auto ea-scroll p-3 select-text">
                      <pre
                        className="ea-mono text-[11.5px] leading-relaxed whitespace-pre"
                        dangerouslySetInnerHTML={{ __html: highlightedFileHtml }}
                      />
                      {filePreview.truncated && (
                        <div className="mt-3 text-[11px]" style={{ color: 'var(--lg-text-muted)' }}>
                          文件较大，仅预览前 256KB，可点击右上角「打开」查看完整内容。
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </aside>
  )
}
