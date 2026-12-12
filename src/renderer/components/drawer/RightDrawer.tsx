import { useShallow } from 'zustand/react/shallow'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowClockwise,
  ArrowSquareOut,
  At,
  CaretRight,
  Check,
  Code,
  Copy,
  Crosshair,
  Eye,
  File,
  FileCode,
  Folder,
  FolderOpen,
  GitDiff,
  Globe,
  Image as ImageIcon,
  MagnifyingGlass,
  Play,
  Plus,
  Stop,
  TerminalWindow,
  Trash,
  ArrowUUpLeft,
  X
} from '@phosphor-icons/react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { WorkspaceFileEntry } from '../../../shared/types/workspace'
import { useAppStore } from '../../stores/appStore'
import {
  useDrawerTabs,
  type DrawerTabKind,
  type OpenDrawerTabSpec,
  type WorkspaceDrawerTab
} from '../../stores/drawer-tabs'
import { updateDraft } from '../../stores/drafts'
import { detectLangFromPath, highlightCode } from '../../utils/highlight'
import {
  formatPickedElementPrompt,
  injectElementPickerScript,
  type PickedPreviewElement
} from '../../utils/preview-inspector'
import { isPreviewableFilePath, PREVIEWABLE_IMAGE_EXTS } from '../../utils/preview-paths'
import { AnsiText } from '../chat/AnsiText'

export { isPreviewableFilePath }

const HIGHLIGHT_CACHE = new Map<string, string>()
function getCachedHighlightHtml(filePath: string, content: string): string {
  const key = `${filePath}:${content.length}:${content.slice(0, 64)}:${content.slice(-32)}`
  const hit = HIGHLIGHT_CACHE.get(key)
  if (hit !== undefined) return hit
  const html = highlightCode(content, detectLangFromPath(filePath))
  if (HIGHLIGHT_CACHE.size >= 24) {
    const firstKey = HIGHLIGHT_CACHE.keys().next().value
    if (firstKey !== undefined) HIGHLIGHT_CACHE.delete(firstKey)
  }
  HIGHLIGHT_CACHE.set(key, html)
  return html
}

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

function collectQuickFiles(entries: WorkspaceFileEntry[], limit = 8, out: string[] = []): string[] {
  for (const e of entries) {
    if (out.length >= limit) break
    if (!e.isDirectory && isPreviewableFilePath(e.relativePath)) {
      out.push(e.relativePath)
    } else if (e.isDirectory && e.children) {
      collectQuickFiles(e.children, limit, out)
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

function tabIconFor(kind: DrawerTabKind, filePath?: string): React.ReactNode {
  if (kind === 'newtab') return <Plus size={12} className="shrink-0" />
  if (kind === 'files') return <FolderOpen size={12} className="shrink-0" />
  if (kind === 'terminal') return <TerminalWindow size={12} className="shrink-0" />
  if (kind === 'diff') return <GitDiff size={12} className="shrink-0" />
  if (kind === 'web-preview') return <Globe size={12} className="shrink-0" />
  if (filePath && /\.html?$/i.test(filePath)) return <Eye size={12} className="shrink-0" />
  return <FileCode size={12} className="shrink-0" />
}

const FileTreeNode: React.FC<{
  entry: WorkspaceFileEntry
  depth: number
  selectedPath: string | null
  forceExpand: boolean
  tabIndex: number
  onOpenFile: (relPath: string) => void
  onInsertFileRef: (relPath: string) => void
}> = React.memo(({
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
          className="ea-focus lg-interactive w-full text-left py-1.5 pr-2 rounded-lg flex items-center gap-1.5 cursor-pointer hover:bg-black/5"
          style={{ paddingLeft: `${depth * 14 + 8}px`, color: 'var(--lg-text-secondary)' }}
        >
          <CaretRight
            size={11}
            className={`transition-transform duration-200 ease-out shrink-0 ${isExpanded ? 'rotate-90' : ''}`}
            aria-hidden="true"
          />
          <Folder size={13} className="shrink-0" style={{ color: 'var(--lg-text-muted)' }} aria-hidden="true" />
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
      className="group flex items-center gap-1 rounded-lg pr-1 transition-colors hover:bg-black/5"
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
        title={isPreviewableFilePath(entry.relativePath) ? `在新标签预览 ${entry.relativePath}` : `用系统程序打开 ${entry.relativePath}`}
      >
        {isImg ? (
          <ImageIcon size={13} className="shrink-0" style={{ color: 'var(--lg-blue)' }} aria-hidden="true" />
        ) : (
          <File
            size={13}
            className="shrink-0"
            style={{ color: isSelected ? 'var(--lg-blue)' : 'var(--lg-text-muted)' }}
            aria-hidden="true"
          />
        )}
        <span className="truncate">{entry.name}</span>
      </button>
      <button
        type="button"
        tabIndex={tabIndex}
        onClick={() => onInsertFileRef(entry.relativePath)}
        className="ea-focus opacity-0 group-hover:opacity-100 p-1 rounded-md cursor-pointer transition-opacity shrink-0"
        style={{ color: 'var(--lg-text-muted)' }}
        title={`将 @${entry.relativePath} 引用到输入框`}
        aria-label={`引用 ${entry.name}`}
      >
        <At size={11} aria-hidden="true" />
      </button>
    </div>
  )
})

const NewTabPane: React.FC<{
  tabId: string
  tabIndex: number
  onChoose: (tabId: string, spec: OpenDrawerTabSpec) => void
  onOpenFile: (relPath: string) => void
}> = React.memo(({ tabId, tabIndex, onChoose, onOpenFile }) => {
  const { workspaceFiles, activeChanges } = useAppStore(
    useShallow((s) => ({
      workspaceFiles: s.workspaceFiles,
      activeChanges: s.activeSession?.changes ?? []
    }))
  )
  const [urlInput, setUrlInput] = useState('')

  const recentFiles = useMemo(() => {
    const changed = Array.from(
      new Set(
        [...activeChanges]
          .reverse()
          .filter((c) => !c.undone && isPreviewableFilePath(c.relativePath))
          .map((c) => c.relativePath)
      )
    ).slice(0, 6)
    if (changed.length > 0) return changed
    return collectQuickFiles(workspaceFiles, 6)
  }, [activeChanges, workspaceFiles])

  const submitUrl = (e: React.FormEvent): void => {
    e.preventDefault()
    const raw = urlInput.trim()
    if (!raw) return
    const normalized = /^https?:\/\//i.test(raw) ? raw : `http://${raw}`
    onChoose(tabId, {
      kind: 'web-preview',
      url: normalized,
      title: normalized.replace(/^https?:\/\//i, '').slice(0, 32)
    })
  }

  return (
    <div className="flex-1 overflow-y-auto ea-scroll p-4 space-y-4">
      <div>
        <div className="text-xs font-semibold" style={{ color: 'var(--lg-text-primary)' }}>
          打开工作区工具
        </div>
        <p className="text-[11px] mt-0.5" style={{ color: 'var(--lg-text-muted)' }}>
          选择要在本标签页查看的内容，支持随时点右上角 + 多开标签。
        </p>
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          tabIndex={tabIndex}
          onClick={() => onChoose(tabId, { kind: 'files', title: '文件树' })}
          className="ea-focus text-left p-3 rounded-xl border cursor-pointer transition-colors hover:border-[var(--lg-border-strong)]"
          style={{
            background: 'var(--lg-content-subtle)',
            borderColor: 'var(--lg-border-hairline)'
          }}
        >
          <FolderOpen size={18} style={{ color: 'var(--lg-blue)' }} className="mb-2" />
          <div className="text-xs font-semibold" style={{ color: 'var(--lg-text-primary)' }}>
            工作区文件树
          </div>
          <div className="text-[11px] mt-0.5 leading-snug" style={{ color: 'var(--lg-text-muted)' }}>
            浏览目录、搜索文件或点击预览
          </div>
        </button>

        <button
          type="button"
          tabIndex={tabIndex}
          onClick={() => onChoose(tabId, { kind: 'terminal', title: '命令终端' })}
          className="ea-focus text-left p-3 rounded-xl border cursor-pointer transition-colors hover:border-[var(--lg-border-strong)]"
          style={{
            background: 'var(--lg-content-subtle)',
            borderColor: 'var(--lg-border-hairline)'
          }}
        >
          <TerminalWindow size={18} style={{ color: 'var(--lg-blue)' }} className="mb-2" />
          <div className="text-xs font-semibold" style={{ color: 'var(--lg-text-primary)' }}>
            命令终端
          </div>
          <div className="text-[11px] mt-0.5 leading-snug" style={{ color: 'var(--lg-text-muted)' }}>
            运行脚本、构建与实时日志
          </div>
        </button>

        <button
          type="button"
          tabIndex={tabIndex}
          onClick={() => onChoose(tabId, { kind: 'diff', title: '改动审阅' })}
          className="ea-focus col-span-2 text-left p-3 rounded-xl border cursor-pointer transition-colors hover:border-[var(--lg-border-strong)] flex items-center justify-between gap-3"
          style={{
            background: 'var(--lg-content-subtle)',
            borderColor: 'var(--lg-border-hairline)'
          }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <GitDiff size={18} style={{ color: 'var(--lg-blue)' }} className="shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-semibold" style={{ color: 'var(--lg-text-primary)' }}>
                改动审阅 (Diff)
              </div>
              <div className="text-[11px] mt-0.5 truncate" style={{ color: 'var(--lg-text-muted)' }}>
                查看本会话红绿代码差异，支持单文件一键撤销
              </div>
            </div>
          </div>
          <span
            className="text-[11px] px-2 py-0.5 rounded-full font-medium shrink-0 ea-tabular"
            style={{
              background: 'var(--lg-blue-soft)',
              color: 'var(--lg-blue)'
            }}
          >
            {activeChanges.filter((c) => !c.undone).length} 处改动
          </span>
        </button>
      </div>

      <form
        onSubmit={submitUrl}
        className="p-3 rounded-xl border space-y-2"
        style={{
          background: 'var(--lg-content-subtle)',
          borderColor: 'var(--lg-border-hairline)'
        }}
      >
        <div className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--lg-text-primary)' }}>
          <Globe size={14} style={{ color: 'var(--lg-blue)' }} />
          <span>网页 / 本地服务预览</span>
        </div>
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            tabIndex={tabIndex}
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="输入 localhost:3000 或网址..."
            className="ea-focus flex-1 min-w-0 h-8 px-2.5 rounded-lg border text-xs outline-none"
            style={{
              background: 'var(--lg-content-surface)',
              borderColor: 'var(--lg-border-hairline)',
              color: 'var(--lg-text-primary)'
            }}
          />
          <button
            type="submit"
            tabIndex={tabIndex}
            disabled={!urlInput.trim()}
            className="ea-focus lg-blue-btn h-8 px-3 rounded-lg text-xs font-medium cursor-pointer disabled:opacity-40 shrink-0"
          >
            打开
          </button>
        </div>
      </form>

      {recentFiles.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[11px] font-medium" style={{ color: 'var(--lg-text-muted)' }}>
            快速打开文件
          </div>
          <div className="space-y-1">
            {recentFiles.map((relPath) => (
              <button
                key={relPath}
                type="button"
                tabIndex={tabIndex}
                onClick={() => onOpenFile(relPath)}
                className="ea-focus w-full text-left px-2.5 py-1.5 rounded-lg border flex items-center gap-2 text-xs cursor-pointer transition-colors hover:border-[var(--lg-border-strong)]"
                style={{
                  background: 'var(--lg-content-surface)',
                  borderColor: 'var(--lg-border-hairline)',
                  color: 'var(--lg-text-primary)'
                }}
              >
                <FileCode size={13} style={{ color: 'var(--lg-blue)' }} className="shrink-0" />
                <span className="truncate ea-mono text-[11px]">{relPath}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
})

const FilesTabPane: React.FC<{
  tabIndex: number
  onOpenFile: (relPath: string) => void
}> = React.memo(({ tabIndex, onOpenFile }) => {
  const {
    workspaces,
    activeWorkspaceId,
    workspaceFiles,
    selectedFilePreviewPath,
    refreshWorkspaceFiles,
    bindFolderToActiveSession,
    queueComposerFileRef
  } = useAppStore(
    useShallow((s) => ({
      workspaces: s.workspaces,
      activeWorkspaceId: s.activeWorkspaceId,
      workspaceFiles: s.workspaceFiles,
      selectedFilePreviewPath: s.selectedFilePreviewPath,
      refreshWorkspaceFiles: s.refreshWorkspaceFiles,
      bindFolderToActiveSession: s.bindFolderToActiveSession,
      queueComposerFileRef: s.queueComposerFileRef
    }))
  )
  const [fileFilter, setFileFilter] = useState('')
  const activeWs = workspaces.find((w) => w.id === activeWorkspaceId)
  const filteredFiles = useMemo(() => filterFileTree(workspaceFiles, fileFilter), [workspaceFiles, fileFilter])

  return (
    <div className="flex-1 flex flex-col min-h-0">
      <div
        className="px-3 py-2 border-b flex items-center gap-1.5 shrink-0"
        style={{ borderColor: 'var(--lg-border-hairline)' }}
      >
        <div
          className="flex-1 flex items-center gap-1.5 h-7 px-2 rounded-lg border"
          style={{
            background: 'var(--lg-content-subtle)',
            borderColor: 'var(--lg-border-hairline)'
          }}
        >
          <MagnifyingGlass size={12} style={{ color: 'var(--lg-text-muted)' }} />
          <input
            type="text"
            tabIndex={tabIndex}
            value={fileFilter}
            onChange={(e) => setFileFilter(e.target.value)}
            placeholder="筛选文件..."
            className="flex-1 min-w-0 bg-transparent text-xs outline-none"
            style={{ color: 'var(--lg-text-primary)' }}
          />
          {fileFilter && (
            <button
              type="button"
              onClick={() => setFileFilter('')}
              className="cursor-pointer opacity-60 hover:opacity-100"
              aria-label="清空筛选"
            >
              <X size={11} />
            </button>
          )}
        </div>
        <button
          type="button"
          tabIndex={tabIndex}
          onClick={() => void refreshWorkspaceFiles()}
          className="ea-focus w-7 h-7 rounded-lg flex items-center justify-center hover:bg-black/5 cursor-pointer shrink-0"
          style={{ color: 'var(--lg-text-muted)' }}
          title="刷新文件树"
          aria-label="刷新文件树"
        >
          <ArrowClockwise size={13} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto ea-scroll p-2 text-xs">
        {!activeWs?.rootPath ? (
          <div className="py-10 px-4 text-center space-y-3">
            <div className="text-xs font-medium" style={{ color: 'var(--lg-text-secondary)' }}>
              当前对话尚未绑定本地文件夹
            </div>
            <button
              type="button"
              tabIndex={tabIndex}
              onClick={() => void bindFolderToActiveSession()}
              className="ea-focus lg-blue-btn h-8 px-3.5 rounded-lg text-xs font-medium cursor-pointer"
            >
              选择工作目录
            </button>
          </div>
        ) : filteredFiles.length === 0 ? (
          <div className="py-10 text-center text-xs" style={{ color: 'var(--lg-text-muted)' }}>
            {fileFilter ? '未找到匹配的文件' : '工作区暂无文件'}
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
              onOpenFile={onOpenFile}
              onInsertFileRef={queueComposerFileRef}
            />
          ))
        )}
      </div>
    </div>
  )
})

const TerminalTabPane: React.FC<{ tabIndex: number }> = React.memo(({ tabIndex }) => {
  const {
    commandLogs,
    runQuickCommand,
    stopQuickCommand,
    clearCommandLogs
  } = useAppStore(
    useShallow((s) => ({
      commandLogs: s.commandLogs,
      runQuickCommand: s.runQuickCommand,
      stopQuickCommand: s.stopQuickCommand,
      clearCommandLogs: s.clearCommandLogs
    }))
  )
  const [quickCmd, setQuickCmd] = useState('')
  const [copiedId, setCopiedId] = useState<string | null>(null)

  const handleSubmit = (e: React.FormEvent): void => {
    e.preventDefault()
    const cmd = quickCmd.trim()
    if (!cmd) return
    setQuickCmd('')
    void runQuickCommand(cmd)
  }

  return (
    <div className="flex-1 flex flex-col min-h-0">
      <form
        onSubmit={handleSubmit}
        className="px-3 py-2 border-b flex items-center gap-1.5 shrink-0"
        style={{ borderColor: 'var(--lg-border-hairline)' }}
      >
        <input
          type="text"
          tabIndex={tabIndex}
          value={quickCmd}
          onChange={(e) => setQuickCmd(e.target.value)}
          placeholder="输入命令并回车，如 pnpm test..."
          className="ea-focus flex-1 min-w-0 h-7 px-2.5 rounded-lg border text-xs ea-mono outline-none"
          style={{
            background: 'var(--lg-content-subtle)',
            borderColor: 'var(--lg-border-hairline)',
            color: 'var(--lg-text-primary)'
          }}
        />
        <button
          type="submit"
          tabIndex={tabIndex}
          disabled={!quickCmd.trim()}
          className="ea-focus lg-blue-btn h-7 px-2.5 rounded-lg text-xs font-medium flex items-center gap-1 cursor-pointer disabled:opacity-40 shrink-0"
        >
          <Play size={11} weight="fill" />
          <span>运行</span>
        </button>
        {commandLogs.length > 0 && (
          <button
            type="button"
            tabIndex={tabIndex}
            onClick={clearCommandLogs}
            className="ea-focus w-7 h-7 rounded-lg flex items-center justify-center hover:bg-black/5 cursor-pointer shrink-0"
            style={{ color: 'var(--lg-text-muted)' }}
            title="清空命令记录"
            aria-label="清空命令记录"
          >
            <Trash size={13} />
          </button>
        )}
      </form>

      <div className="flex-1 overflow-y-auto ea-scroll p-3 space-y-2.5">
        {commandLogs.length === 0 ? (
          <div className="py-12 text-center text-xs" style={{ color: 'var(--lg-text-muted)' }}>
            在上方输入命令即可在当前工作目录实时运行
          </div>
        ) : (
          commandLogs.map((log) => (
            <div
              key={log.id}
              className="rounded-xl border overflow-hidden text-xs"
              style={{
                background: 'var(--lg-content-surface)',
                borderColor: 'var(--lg-border-hairline)'
              }}
            >
              <div
                className="px-2.5 py-1.5 border-b flex items-center justify-between gap-2"
                style={{
                  background: 'var(--lg-content-subtle)',
                  borderColor: 'var(--lg-border-hairline)'
                }}
              >
                <span className="ea-mono truncate font-medium" style={{ color: 'var(--lg-text-primary)' }}>
                  $ {log.command}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  {log.running ? (
                    <button
                      type="button"
                      onClick={() => void stopQuickCommand(log.id)}
                      className="px-2 py-0.5 rounded-md text-[11px] font-medium flex items-center gap-1 cursor-pointer"
                      style={{ background: 'var(--lg-danger-soft)', color: 'var(--lg-danger)' }}
                    >
                      <Stop size={10} weight="fill" />
                      停止
                    </button>
                  ) : (
                    <span
                      className="text-[11px]"
                      style={{
                        color: log.aborted
                          ? 'var(--lg-warning)'
                          : log.isError
                            ? 'var(--lg-danger)'
                            : 'var(--lg-success)'
                      }}
                    >
                      {log.aborted ? '已停止' : log.isError ? '失败' : '完成'}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(log.output || '')
                      setCopiedId(log.id)
                      setTimeout(() => setCopiedId((p) => (p === log.id ? null : p)), 1200)
                    }}
                    className="p-1 rounded hover:bg-black/5 cursor-pointer"
                    style={{ color: 'var(--lg-text-muted)' }}
                    aria-label="复制输出"
                  >
                    {copiedId === log.id ? <Check size={11} /> : <Copy size={11} />}
                  </button>
                </div>
              </div>
              <pre
                className="m-0 p-2.5 text-[11px] leading-relaxed ea-mono whitespace-pre-wrap break-all max-h-72 overflow-y-auto ea-scroll select-text"
                style={{ color: 'var(--lg-text-secondary)' }}
              >
                <AnsiText text={log.output || (log.running ? '执行中...' : '（无输出）')} />
              </pre>
            </div>
          ))
        )}
      </div>
    </div>
  )
})

const FilePreviewTabPane: React.FC<{
  filePath: string
  isActive: boolean
  tabIndex: number
}> = React.memo(({ filePath, isActive, tabIndex }) => {
  const {
    workspaces,
    activeWorkspaceId,
    workspaceChangeRevision,
    showToast
  } = useAppStore(
    useShallow((s) => ({
      workspaces: s.workspaces,
      activeWorkspaceId: s.activeWorkspaceId,
      workspaceChangeRevision: s.workspaceChangeRevision,
      showToast: s.showToast
    }))
  )
  const activeWs = workspaces.find((w) => w.id === activeWorkspaceId)
  const [autoRefresh, setAutoRefresh] = useState(true)
  const [htmlViewMode, setHtmlViewMode] = useState<'render' | 'source'>('render')
  const [pickMode, setPickMode] = useState(false)
  const [fitDesktop, setFitDesktop] = useState(true)
  const [viewportWidth, setViewportWidth] = useState(420)
  const [refreshTick, setRefreshTick] = useState(0)
  const [copied, setCopied] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const [fileData, setFileData] = useState<{
    loading: boolean
    content?: string
    dataUrl?: string
    isImage?: boolean
    size?: number
    truncated?: boolean
    fullPath?: string
    previewUrl?: string
    error?: string
  }>({ loading: true })

  const isHtml = /\.html?$/i.test(filePath)
  const isMarkdown = /\.(md|markdown)$/i.test(filePath)

  useEffect(() => {
    if (!activeWs?.rootPath) {
      setFileData({ loading: false, error: '当前会话尚未绑定本地工作区' })
      return
    }
    let cancelled = false
    setFileData((prev) => ({ ...prev, loading: !prev.content && !prev.dataUrl }))
    void window.api.workspace
      .readFile(activeWorkspaceId, filePath)
      .then((res) => {
        if (cancelled) return
        setFileData({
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
      })
      .catch((err) => {
        if (!cancelled) {
          setFileData({ loading: false, error: err instanceof Error ? err.message : String(err) })
        }
      })
    return () => {
      cancelled = true
    }
  }, [filePath, activeWorkspaceId, activeWs?.rootPath, autoRefresh ? workspaceChangeRevision : 0, refreshTick])

  useEffect(() => {
    if (!pickMode || !isActive) return
    const onMessage = (ev: MessageEvent): void => {
      const data = ev.data as { type?: string; payload?: PickedPreviewElement } | null
      if (!data || data.type !== 'ea:element-picked' || !data.payload) return
      const picked = data.payload
      const sessionId = useAppStore.getState().activeSession?.id
      setPickMode(false)
      if (!sessionId) return
      const promptBlock = formatPickedElementPrompt(picked)
      updateDraft(sessionId, (d) => ({
        ...d,
        text: d.text.trim() ? `${promptBlock}\n${d.text}` : promptBlock
      }))
      showToast(`已选中 <${picked.tag}> 元素，直接输入修改要求即可`, 2800)
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [pickMode, isActive, showToast])

  useEffect(() => {
    if (!isActive) return
    const el = containerRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const update = (): void => {
      if (el.clientWidth > 0) setViewportWidth(el.clientWidth)
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [isActive])

  const highlightedHtml = useMemo(() => {
    if (!fileData.content || isMarkdown || (isHtml && htmlViewMode === 'render')) return ''
    return getCachedHighlightHtml(filePath, fileData.content)
  }, [fileData.content, filePath, isMarkdown, isHtml, htmlViewMode])

  const htmlSrcDoc = useMemo(() => {
    if (!isHtml || !fileData.content) return ''
    const base = fileData.fullPath ? injectHtmlBaseHref(fileData.content, fileData.fullPath) : fileData.content
    return pickMode ? injectElementPickerScript(base, filePath) : base
  }, [isHtml, fileData.content, fileData.fullPath, pickMode])

  const scale = fitDesktop ? Math.min(1, Math.max(0.28, (viewportWidth - 16) / 1280)) : 1

  return (
    <div className="flex-1 flex flex-col min-h-0">
      <div
        className="px-3 py-1.5 border-b flex items-center justify-between gap-2 text-[11px] shrink-0"
        style={{
          background: 'var(--lg-content-subtle)',
          borderColor: 'var(--lg-border-hairline)'
        }}
      >
        <div className="min-w-0 flex items-center gap-1.5">
          <span className="truncate ea-mono" style={{ color: 'var(--lg-text-secondary)' }} title={filePath}>
            {filePath}
          </span>
          {fileData.size !== undefined && (
            <span className="shrink-0" style={{ color: 'var(--lg-text-muted)' }}>
              {formatBytes(fileData.size)}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {isHtml && (
            <>
              <button
                type="button"
                tabIndex={tabIndex}
                onClick={() => {
                  setHtmlViewMode('render')
                  setPickMode((v) => !v)
                }}
                className="ea-focus h-6 px-2 rounded-md flex items-center gap-1 cursor-pointer border"
                style={{
                  background: pickMode ? 'var(--lg-blue)' : 'var(--lg-content-surface)',
                  borderColor: pickMode ? 'var(--lg-blue)' : 'var(--lg-border-hairline)',
                  color: pickMode ? '#FFFFFF' : 'var(--lg-text-secondary)'
                }}
                title="点击预览画面中的元素直接发送到对话修改"
              >
                <Crosshair size={11} />
                <span>{pickMode ? '点选中' : '点选修改'}</span>
              </button>
              <button
                type="button"
                tabIndex={tabIndex}
                onClick={() => setHtmlViewMode((m) => (m === 'render' ? 'source' : 'render'))}
                className="ea-focus h-6 px-2 rounded-md border cursor-pointer"
                style={{
                  background: 'var(--lg-content-surface)',
                  borderColor: 'var(--lg-border-hairline)',
                  color: 'var(--lg-text-secondary)'
                }}
                title="切换渲染/源码视图"
              >
                {htmlViewMode === 'render' ? <Code size={12} /> : <Eye size={12} />}
              </button>
              {htmlViewMode === 'render' && (
                <button
                  type="button"
                  tabIndex={tabIndex}
                  onClick={() => setFitDesktop((v) => !v)}
                  className="ea-focus h-6 px-1.5 rounded-md border cursor-pointer"
                  style={{
                    background: 'var(--lg-content-surface)',
                    borderColor: 'var(--lg-border-hairline)',
                    color: 'var(--lg-text-secondary)'
                  }}
                >
                  {fitDesktop ? '适配' : '1:1'}
                </button>
              )}
            </>
          )}
          <button
            type="button"
            tabIndex={tabIndex}
            onClick={() => setAutoRefresh((v) => !v)}
            className="ea-focus h-6 px-1.5 rounded-md border cursor-pointer"
            style={{
              background: autoRefresh ? 'var(--lg-blue-soft)' : 'var(--lg-content-surface)',
              borderColor: 'var(--lg-border-hairline)',
              color: autoRefresh ? 'var(--lg-blue)' : 'var(--lg-text-muted)'
            }}
            title="文件改动时自动刷新预览"
          >
            自动
          </button>
          <button
            type="button"
            tabIndex={tabIndex}
            onClick={() => setRefreshTick((k) => k + 1)}
            className="ea-focus w-6 h-6 rounded-md flex items-center justify-center hover:bg-black/5 cursor-pointer"
            style={{ color: 'var(--lg-text-muted)' }}
            title="手动刷新"
          >
            <ArrowClockwise size={12} />
          </button>
          {fileData.content && (
            <button
              type="button"
              tabIndex={tabIndex}
              onClick={() => {
                void navigator.clipboard.writeText(fileData.content || '')
                setCopied(true)
                setTimeout(() => setCopied(false), 1200)
              }}
              className="ea-focus w-6 h-6 rounded-md flex items-center justify-center hover:bg-black/5 cursor-pointer"
              style={{ color: 'var(--lg-text-muted)' }}
              title="复制全文"
            >
              {copied ? <Check size={12} /> : <Copy size={12} />}
            </button>
          )}
          <button
            type="button"
            tabIndex={tabIndex}
            onClick={() => void window.api.shell.openPath(filePath, { workspaceId: activeWorkspaceId })}
            className="ea-focus w-6 h-6 rounded-md flex items-center justify-center hover:bg-black/5 cursor-pointer"
            style={{ color: 'var(--lg-text-muted)' }}
            title="使用系统默认程序打开"
          >
            <ArrowSquareOut size={12} />
          </button>
        </div>
      </div>

      <div ref={containerRef} className="flex-1 overflow-auto ea-scroll select-text">
        {fileData.loading ? (
          <div className="p-6 text-xs text-center" style={{ color: 'var(--lg-text-muted)' }}>
            正在读取文件...
          </div>
        ) : fileData.error ? (
          <div className="p-4 text-xs" style={{ color: 'var(--lg-danger)' }}>
            {fileData.error}
          </div>
        ) : fileData.isImage && fileData.dataUrl ? (
          <div className="p-4 flex items-center justify-center min-h-full">
            <img src={fileData.dataUrl} alt={filePath} className="max-w-full max-h-[75vh] rounded-lg border" style={{ borderColor: 'var(--lg-border-hairline)' }} />
          </div>
        ) : isHtml && htmlViewMode === 'render' ? (
          <div className="p-2 min-h-full flex justify-center" style={{ background: 'var(--lg-content-subtle)' }}>
            <div
              style={{
                width: fitDesktop ? `${Math.round(1280 * scale)}px` : '100%',
                minHeight: '640px',
                overflow: 'hidden',
                borderRadius: '8px',
                border: '1px solid var(--lg-border-hairline)',
                background: '#FFFFFF'
              }}
            >
              <iframe
                key={`${filePath}-${refreshTick}-${pickMode ? 'pick' : 'view'}`}
                title={filePath}
                src={pickMode ? undefined : fileData.previewUrl}
                srcDoc={pickMode || !fileData.previewUrl ? htmlSrcDoc : undefined}
                sandbox="allow-scripts allow-same-origin allow-forms"
                style={{
                  width: fitDesktop ? '1280px' : '100%',
                  height: fitDesktop ? `${Math.round(900 / scale)}px` : '780px',
                  transform: fitDesktop ? `scale(${scale})` : undefined,
                  transformOrigin: 'top left',
                  border: 'none',
                  display: 'block'
                }}
              />
            </div>
          </div>
        ) : isMarkdown ? (
          <div className="p-4 text-xs leading-relaxed ea-prose">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{fileData.content || ''}</ReactMarkdown>
          </div>
        ) : (
          <pre className="m-0 p-3 text-[11.5px] leading-relaxed ea-mono whitespace-pre overflow-x-auto">
            <code
              className="hljs"
              dangerouslySetInnerHTML={{ __html: highlightedHtml }}
            />
          </pre>
        )}
      </div>
    </div>
  )
})

const DiffTabPane: React.FC<{
  tabIndex: number
  onOpenFile: (relPath: string) => void
}> = React.memo(({ tabIndex, onOpenFile }) => {
  const { changes, undoFileChange, showToast } = useAppStore(
    useShallow((s) => ({
      changes: s.activeSession?.changes ?? [],
      undoFileChange: s.undoFileChange,
      showToast: s.showToast
    }))
  )
  const sorted = useMemo(() => [...changes].reverse(), [changes])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const active = sorted.find((c) => c.snapshotId === selectedId) ?? sorted[0] ?? null

  if (sorted.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-2 text-xs">
        <GitDiff size={24} style={{ color: 'var(--lg-text-muted)' }} />
        <div className="font-medium" style={{ color: 'var(--lg-text-secondary)' }}>
          当前对话暂无文件改动记录
        </div>
        <div className="text-[11px]" style={{ color: 'var(--lg-text-muted)' }}>
          当助手创建或修改工作区文件后，这里会自动展示逐行红绿 Diff
        </div>
      </div>
    )
  }

  return (
    <div className="flex-1 flex flex-col min-h-0">
      <div
        className="max-h-44 overflow-y-auto ea-scroll border-b p-2 space-y-1 shrink-0"
        style={{ borderColor: 'var(--lg-border-hairline)' }}
      >
        {sorted.map((c) => {
          const isSel = active?.snapshotId === c.snapshotId
          return (
            <button
              key={c.snapshotId}
              type="button"
              tabIndex={tabIndex}
              onClick={() => setSelectedId(c.snapshotId)}
              className="ea-focus w-full text-left px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 text-xs cursor-pointer transition-colors"
              style={{
                background: isSel ? 'var(--lg-blue-soft)' : 'transparent',
                color: isSel ? 'var(--lg-blue)' : 'var(--lg-text-primary)',
                opacity: c.undone ? 0.55 : 1
              }}
            >
              <span className={`truncate ea-mono text-[11px] ${c.undone ? 'line-through' : ''}`}>
                {c.relativePath}
              </span>
              <span className="shrink-0 ea-tabular text-[10.5px] flex items-center gap-1.5">
                <span style={{ color: 'var(--lg-success)' }}>+{c.additions}</span>
                <span style={{ color: 'var(--lg-danger)' }}>-{c.deletions}</span>
              </span>
            </button>
          )
        })}
      </div>

      {active && (
        <div className="flex-1 flex flex-col min-h-0">
          <div
            className="px-3 py-1.5 border-b flex items-center justify-between gap-2 text-[11px] shrink-0"
            style={{
              background: 'var(--lg-content-subtle)',
              borderColor: 'var(--lg-border-hairline)'
            }}
          >
            <span className="truncate ea-mono" style={{ color: 'var(--lg-text-secondary)' }}>
              {active.relativePath}
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                tabIndex={tabIndex}
                onClick={() => onOpenFile(active.relativePath)}
                className="ea-focus h-6 px-2 rounded-md border cursor-pointer"
                style={{
                  background: 'var(--lg-content-surface)',
                  borderColor: 'var(--lg-border-hairline)',
                  color: 'var(--lg-text-secondary)'
                }}
              >
                预览文件
              </button>
              {!active.undone && (
                <button
                  type="button"
                  tabIndex={tabIndex}
                  onClick={() => {
                    void undoFileChange(active.snapshotId).then(() => {
                      showToast(`已撤销 ${active.relativePath} 的改动`, 2000)
                    })
                  }}
                  className="ea-focus h-6 px-2 rounded-md border flex items-center gap-1 cursor-pointer"
                  style={{
                    background: 'var(--lg-danger-soft)',
                    borderColor: 'var(--lg-border-hairline)',
                    color: 'var(--lg-danger)'
                  }}
                >
                  <ArrowUUpLeft size={11} />
                  <span>撤销改动</span>
                </button>
              )}
            </div>
          </div>
          <pre className="flex-1 overflow-auto ea-scroll m-0 p-3 text-[11px] leading-relaxed ea-mono select-text">
            {(active.diff || '（无详细文本差异）').split('\n').map((line, i) => {
              const isAdd = line.startsWith('+') && !line.startsWith('+++')
              const isDel = line.startsWith('-') && !line.startsWith('---')
              const isHunk = line.startsWith('@@')
              return (
                <div
                  key={i}
                  className="px-1.5 -mx-1.5 rounded-xs"
                  style={{
                    background: isAdd
                      ? 'rgba(22, 163, 74, 0.12)'
                      : isDel
                        ? 'rgba(220, 38, 38, 0.12)'
                        : undefined,
                    color: isAdd
                      ? 'var(--lg-success)'
                      : isDel
                        ? 'var(--lg-danger)'
                        : isHunk
                          ? 'var(--lg-blue)'
                          : 'var(--lg-text-secondary)'
                  }}
                >
                  {line || ' '}
                </div>
              )
            })}
          </pre>
        </div>
      )}
    </div>
  )
})

const WebPreviewTabPane: React.FC<{
  url: string
  isActive: boolean
  tabIndex: number
}> = React.memo(({ url, isActive, tabIndex }) => {
  const showToast = useAppStore((s) => s.showToast)
  const [refreshTick, setRefreshTick] = useState(0)
  const [pickMode, setPickMode] = useState(false)
  const [pickHtml, setPickHtml] = useState<string | null>(null)
  const isLoopback = /^http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?(?:\/|$)/i.test(url)
  const [reader, setReader] = useState<{ loading: boolean; markdown?: string; error?: string }>({ loading: false })

  useEffect(() => {
    if (!isLoopback || !pickMode) {
      setPickHtml(null)
      return
    }
    let cancelled = false
    void fetch(url)
      .then((r) => r.text())
      .then((html) => {
        if (cancelled) return
        const origin = new URL(url).origin + '/'
        const baseTag = `<base href="${origin}">`
        const withBase = /<head[\s>]/i.test(html)
          ? html.replace(/<head([^>]*)>/i, `<head$1>${baseTag}`)
          : `${baseTag}${html}`
        setPickHtml(injectElementPickerScript(withBase, url))
      })
      .catch(() => {
        if (!cancelled) {
          setPickMode(false)
          showToast('无法读取本地页面源码，请确认本地开发服务允许访问', 2600)
        }
      })
    return () => {
      cancelled = true
    }
  }, [url, isLoopback, pickMode, refreshTick, showToast])

  useEffect(() => {
    if (!pickMode || !isActive) return
    const onMessage = (ev: MessageEvent): void => {
      const data = ev.data as { type?: string; payload?: PickedPreviewElement } | null
      if (!data || data.type !== 'ea:element-picked' || !data.payload) return
      const picked = data.payload
      const sessionId = useAppStore.getState().activeSession?.id
      setPickMode(false)
      if (!sessionId) return
      const promptBlock = formatPickedElementPrompt(picked)
      updateDraft(sessionId, (d) => ({
        ...d,
        text: d.text.trim() ? `${promptBlock}\n${d.text}` : promptBlock
      }))
      showToast(`已选中 <${picked.tag}> 元素，直接输入修改要求即可`, 2800)
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [pickMode, isActive, showToast])

  useEffect(() => {
    if (isLoopback) return
    let cancelled = false
    setReader({ loading: true })
    void window.api.web
      .fetchPreview(url)
      .then((res) => {
        if (!cancelled) {
          setReader({ loading: false, markdown: res.preview?.markdown, error: res.ok ? undefined : res.error })
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setReader({ loading: false, error: err instanceof Error ? err.message : String(err) })
        }
      })
    return () => {
      cancelled = true
    }
  }, [url, isLoopback, refreshTick])

  return (
    <div className="flex-1 flex flex-col min-h-0">
      <div
        className="px-3 py-1.5 border-b flex items-center justify-between gap-2 text-[11px] shrink-0"
        style={{
          background: 'var(--lg-content-subtle)',
          borderColor: 'var(--lg-border-hairline)'
        }}
      >
        <span className="truncate ea-mono" style={{ color: 'var(--lg-text-secondary)' }} title={url}>
          {url}
        </span>
        <div className="flex items-center gap-1 shrink-0">
          {isLoopback && (
            <button
              type="button"
              tabIndex={tabIndex}
              onClick={() => setPickMode((v) => !v)}
              className="ea-focus h-6 px-2 rounded-md flex items-center gap-1 cursor-pointer border"
              style={{
                background: pickMode ? 'var(--lg-blue)' : 'var(--lg-content-surface)',
                borderColor: pickMode ? 'var(--lg-blue)' : 'var(--lg-border-hairline)',
                color: pickMode ? '#FFFFFF' : 'var(--lg-text-secondary)'
              }}
              title="点击本地开发服页面中的任意元素直接发送到对话修改"
            >
              <Crosshair size={11} />
              <span>{pickMode ? '点选中' : '点选修改'}</span>
            </button>
          )}
          <button
            type="button"
            tabIndex={tabIndex}
            onClick={() => setRefreshTick((k) => k + 1)}
            className="ea-focus w-6 h-6 rounded-md flex items-center justify-center hover:bg-black/5 cursor-pointer"
            style={{ color: 'var(--lg-text-muted)' }}
            title="刷新"
          >
            <ArrowClockwise size={12} />
          </button>
          <button
            type="button"
            tabIndex={tabIndex}
            onClick={() => void window.api.shell.openExternal(url)}
            className="ea-focus w-6 h-6 rounded-md flex items-center justify-center hover:bg-black/5 cursor-pointer"
            style={{ color: 'var(--lg-text-muted)' }}
            title="在默认浏览器中打开"
          >
            <ArrowSquareOut size={12} />
          </button>
        </div>
      </div>

      {isLoopback ? (
        <iframe
          key={`${url}-${refreshTick}-${pickMode ? 'pick' : 'view'}`}
          title={url}
          src={pickMode && pickHtml ? undefined : url}
          srcDoc={pickMode && pickHtml ? pickHtml : undefined}
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
          className="flex-1 w-full border-0 bg-white"
        />
      ) : (
        <div className="flex-1 overflow-y-auto ea-scroll p-4 text-xs leading-relaxed select-text">
          {reader.loading ? (
            <div className="py-10 text-center" style={{ color: 'var(--lg-text-muted)' }}>
              正在提取网页内容...
            </div>
          ) : reader.error ? (
            <div style={{ color: 'var(--lg-danger)' }}>{reader.error}</div>
          ) : (
            <div className="ea-prose">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{reader.markdown || '暂无可展示正文'}</ReactMarkdown>
            </div>
          )}
        </div>
      )}
    </div>
  )
})

export const RightDrawer: React.FC = () => {
  const {
    drawerOpen,
    drawerWidth,
    activeWorkspaceId,
    setDrawerOpen,
    setDrawerWidth,
    openFilePreview,
    showToast
  } = useAppStore(
    useShallow((state) => ({
      drawerOpen: state.drawerOpen,
      drawerWidth: state.drawerWidth,
      activeWorkspaceId: state.activeWorkspaceId,
      setDrawerOpen: state.setDrawerOpen,
      setDrawerWidth: state.setDrawerWidth,
      openFilePreview: state.openFilePreview,
      showToast: state.showToast
    }))
  )

  const { tabs, activeTabId, setActiveTab, openNewTab, replaceTab, closeTab } = useDrawerTabs(
    useShallow((s) => ({
      tabs: s.tabs,
      activeTabId: s.activeTabId,
      setActiveTab: s.setActiveTab,
      openNewTab: s.openNewTab,
      replaceTab: s.replaceTab,
      closeTab: s.closeTab
    }))
  )

  const [resizing, setResizing] = useState(false)
  const resizeOriginRef = useRef<{ startX: number; startWidth: number } | null>(null)
  const tabIndex = drawerOpen ? 0 : -1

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

  const handleOpenWorkspaceFile = useCallback(
    (relPath: string): void => {
      if (isPreviewableFilePath(relPath)) {
        openFilePreview(relPath)
      } else {
        void window.api.shell.openPath(relPath, { workspaceId: activeWorkspaceId }).then((res) => {
          if (!res.ok) showToast(res.error || '无法打开该文件', 2600)
        })
      }
    },
    [openFilePreview, activeWorkspaceId, showToast]
  )

  return (
    <aside
      aria-label="工作区多标签侧栏"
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
          className="absolute left-0 top-0 bottom-0 w-1.5 cursor-col-resize z-20 hover:bg-orange-500/20 transition-colors"
          title="拖拽调整右侧栏宽度"
        />
      )}

      <div className="workspace-drawer-content flex-1 flex flex-col min-h-0">
        {/* Browser-Style Dynamic Tab Strip */}
        <div
          className="px-2 pt-2 pb-1.5 border-b flex items-center gap-1 shrink-0"
          style={{
            background: 'var(--lg-content-subtle)',
            borderColor: 'var(--lg-border-hairline)'
          }}
        >
          <div
            className="flex-1 flex items-center gap-1 overflow-x-auto no-scrollbar min-w-0"
            role="tablist"
            aria-label="工作区标签页"
          >
            {tabs.map((tab: WorkspaceDrawerTab) => {
              const active = tab.id === activeTabId
              return (
                <div
                  key={tab.id}
                  role="tab"
                  aria-selected={active}
                  onMouseDown={(e) => {
                    if (e.button === 1) {
                      e.preventDefault()
                      closeTab(tab.id)
                    }
                  }}
                  className="drawer-tab-item group flex items-center gap-1.5 h-7 pl-2 pr-1 rounded-lg border text-[11.5px] max-w-[152px] shrink-0 transition-colors cursor-pointer"
                  style={{
                    background: active ? 'var(--lg-content-surface)' : 'transparent',
                    borderColor: active ? 'var(--lg-border-strong)' : 'transparent',
                    color: active ? 'var(--lg-text-primary)' : 'var(--lg-text-muted)'
                  }}
                  onClick={() => setActiveTab(tab.id)}
                  title={tab.filePath || tab.url || tab.title}
                >
                  <span style={{ color: active ? 'var(--lg-blue)' : 'var(--lg-text-muted)' }}>
                    {tabIconFor(tab.kind, tab.filePath)}
                  </span>
                  <span className="truncate font-medium">{tab.title}</span>
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={(e) => {
                      e.stopPropagation()
                      closeTab(tab.id)
                    }}
                    className="w-4 h-4 rounded flex items-center justify-center opacity-55 hover:opacity-100 hover:bg-black/10 cursor-pointer shrink-0"
                    aria-label={`关闭 ${tab.title}`}
                  >
                    <X size={10} />
                  </button>
                </div>
              )
            })}
            <button
              type="button"
              tabIndex={tabIndex}
              onClick={() => openNewTab()}
              className="ea-focus w-7 h-7 rounded-lg flex items-center justify-center hover:bg-black/5 cursor-pointer shrink-0"
              style={{ color: 'var(--lg-text-secondary)' }}
              title="新建标签页"
              aria-label="新建标签页"
            >
              <Plus size={13} weight="bold" />
            </button>
          </div>

          <button
            type="button"
            tabIndex={tabIndex}
            onClick={() => setDrawerOpen(false)}
            className="ea-focus w-7 h-7 rounded-lg flex items-center justify-center hover:bg-black/5 cursor-pointer shrink-0"
            style={{ color: 'var(--lg-text-muted)' }}
            title="收起右侧栏 (Ctrl+\)"
            aria-label="收起右侧栏"
          >
            <X size={13} />
          </button>
        </div>

        {/* Keep-Alive Tab Content Panes: 0ms switch, preserves iframe/scroll/terminal state */}
        <div className="flex-1 flex flex-col min-h-0 relative">
          {tabs.map((tab) => {
            const isActive = tab.id === activeTabId
            return (
              <div
                key={tab.id}
                hidden={!isActive}
                className="flex-1 flex flex-col min-h-0"
              >
                {tab.kind === 'newtab' ? (
                  <NewTabPane
                    tabId={tab.id}
                    tabIndex={tabIndex}
                    onChoose={replaceTab}
                    onOpenFile={handleOpenWorkspaceFile}
                  />
                ) : tab.kind === 'files' ? (
                  <FilesTabPane tabIndex={tabIndex} onOpenFile={handleOpenWorkspaceFile} />
                ) : tab.kind === 'terminal' ? (
                  <TerminalTabPane tabIndex={tabIndex} />
                ) : tab.kind === 'diff' ? (
                  <DiffTabPane tabIndex={tabIndex} onOpenFile={handleOpenWorkspaceFile} />
                ) : tab.kind === 'file-preview' && tab.filePath ? (
                  <FilePreviewTabPane filePath={tab.filePath} isActive={isActive} tabIndex={tabIndex} />
                ) : tab.kind === 'web-preview' && tab.url ? (
                  <WebPreviewTabPane url={tab.url} isActive={isActive} tabIndex={tabIndex} />
                ) : (
                  <NewTabPane
                    tabId={tab.id}
                    tabIndex={tabIndex}
                    onChoose={replaceTab}
                    onOpenFile={handleOpenWorkspaceFile}
                  />
                )}
              </div>
            )
          })}
        </div>
      </div>
    </aside>
  )
}
