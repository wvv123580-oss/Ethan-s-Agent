import { useShallow } from 'zustand/react/shallow'
import React, { startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowClockwise,
  ArrowDown,
  ArrowSquareOut,
  CaretDown,
  Check,
  CheckCircle,
  Circle,
  Copy,
  FileText,
  FolderOpen,
  FolderSimple,
  GitFork,
  Globe,
  PenNib,
  Play,
  Robot,
  WarningCircle
} from '@phosphor-icons/react'
import type { Components } from 'react-markdown'
import type { FileChangeRecord } from '../../../shared/types/agent'
import type { ContentBlock, NormalizedMessage } from '../../../shared/types/provider'
import type { WorkspaceFileEntry } from '../../../shared/types/workspace'
import appIconUrl from '../../assets/app-icon.png'
import { useAppStore, type LiveThinkingSegment } from '../../stores/appStore'
import { isRunBusy } from '../../stores/run-state'
import { ENGINE_LABELS } from '../workbench/engine-labels'
import { formatToolAction } from '../../utils/tool-labels'
import { ApprovalCard } from './ApprovalCard'
import { AssistantResponse, LiveAssistantResponse } from './AssistantResponse'
import { CodeBlock } from './CodeBlock'
import { Composer } from './Composer'
import { ExecutionTimeline, type TimelineToolEntry } from './ExecutionTimeline'
import { GoogleErrorCard } from './GoogleErrorCard'
import { InlineActionStrip } from './InlineActionStrip'
import { OnboardingCard } from './OnboardingCard'
import { QuestionGuideCard } from './QuestionGuideCard'
import { StreamingMarkdown } from './StreamingMarkdown'
import { TurnRollbackBar } from './TurnRollbackBar'
import { isPreviewableFilePath } from '../../utils/preview-paths'
import { extractQuestionGuide } from '../../utils/question-guide'

const FIRST_FRAME_VISIBLE_MESSAGES = 12
const INITIAL_VISIBLE_MESSAGES = 48
const EXPAND_MESSAGES_STEP = 40

const STARTER_PROMPTS = [
  {
    icon: FileText,
    title: '整理文档与项目',
    desc: '快速梳理当前文件夹结构与重点内容',
    prompt: '帮我梳理一下当前工作目录的内容结构，并用通俗易懂的方式总结重点。'
  },
  {
    icon: PenNib,
    title: '撰写与润色文案',
    desc: '把零散想法改写成清晰得体的邮件或方案',
    prompt: '我想写一份简明清晰的项目进度汇报，请先问我 3 个关键问题，然后帮我生成初稿。'
  },
  {
    icon: Globe,
    title: '联网查资料对比',
    desc: '搜集最新信息并整理成一目了然的结论',
    prompt: '请帮我联网搜集并对比目前最受好评的 3 款效率工具，整理成清晰的优缺点清单。'
  }
]

function collectWorkspaceFileMap(
  entries: WorkspaceFileEntry[],
  out = new Map<string, string>()
): Map<string, string> {
  for (const e of entries) {
    if (!e.isDirectory) {
      out.set(e.relativePath, e.relativePath)
      if (!out.has(e.name)) out.set(e.name, e.relativePath)
    } else if (e.children) {
      collectWorkspaceFileMap(e.children, out)
    }
  }
  return out
}

interface HistoryMessageItemProps {
  msg: NormalizedMessage
  toolResultById: Map<string, { output: string; isError?: boolean }>
  changeBySnapshotOrTool: FileChangeRecord[]
  isLastInTurn: boolean
  isCopied: boolean
  isBusy: boolean
  markdownComponents: Components
  onCopy: (msgId: string, content: string) => void
  onRetry: (msgId: string) => void
  onFork: (msgId: string) => void
}

const HistoryMessageItem: React.FC<HistoryMessageItemProps> = React.memo(
  ({
    msg,
    toolResultById,
    changeBySnapshotOrTool,
    isLastInTurn,
    isCopied,
    isBusy,
    markdownComponents,
    onCopy,
    onRetry,
    onFork
  }) => {
    const onlyToolResults = msg.blocks.every((b) => b.type === 'tool_result')
    if (msg.role === 'user' && onlyToolResults) {
      return null
    }

    if (msg.role === 'user') {
      return (
        <div data-turn-anchor={msg.id} className="conversation-history-item flex justify-end pt-1">
          <div
            className="conversation-user-note max-w-[82%] px-4 py-3 space-y-2"
          >
            {msg.blocks.map((b: ContentBlock, idx: number) => {
              if (b.type === 'image') {
                return (
                  <img
                    key={idx}
                    src={`data:${b.mimeType};base64,${b.base64}`}
                    alt={b.name ?? '已附加图片'}
                    className="max-h-48 rounded-lg border"
                    style={{ borderColor: 'var(--lg-border-hairline)' }}
                  />
                )
              }
              if (b.type === 'text') {
                return (
                  <div
                    key={idx}
                    className="text-sm leading-relaxed whitespace-pre-wrap break-words"
                    style={{ color: 'var(--lg-text-primary)' }}
                  >
                    {b.text}
                  </div>
                )
              }
              return null
            })}
          </div>
        </div>
      )
    }

    if (msg.role === 'assistant') {
      // Strictly preserve chronological order of thinking, tool_calls, and prose text top-to-bottom
      type ChronologicalGroup =
        | {
            type: 'timeline'
            key: string
            thinkingSegments: LiveThinkingSegment[]
            tools: TimelineToolEntry[]
          }
        | {
            type: 'text'
            key: string
            text: string
          }

      const groups: ChronologicalGroup[] = []
      let currentTimeline: Extract<ChronologicalGroup, { type: 'timeline' }> | null = null
      let fullTextContent = ''
      let totalToolCount = 0

      const flushTimeline = (): void => {
        if (currentTimeline && (currentTimeline.thinkingSegments.length > 0 || currentTimeline.tools.length > 0)) {
          groups.push(currentTimeline)
        }
        currentTimeline = null
      }

      for (let i = 0; i < msg.blocks.length; i++) {
        const b = msg.blocks[i]
        if (b.type === 'thinking' && b.thinking.trim()) {
          if (!currentTimeline) {
            currentTimeline = {
              type: 'timeline',
              key: `${msg.id}_tl_${i}`,
              thinkingSegments: [],
              tools: []
            }
          }
          currentTimeline.thinkingSegments.push({
            id: `${msg.id}_think_${i}`,
            text: b.thinking,
            startedAt: msg.createdAt,
            endedAt: msg.createdAt,
            afterToolCount: currentTimeline.tools.length
          })
        } else if (b.type === 'tool_call') {
          totalToolCount++
          if (!currentTimeline) {
            currentTimeline = {
              type: 'timeline',
              key: `${msg.id}_tl_${i}`,
              thinkingSegments: [],
              tools: []
            }
          }
          const res = toolResultById.get(b.id)
          const rawInputPath =
            typeof b.input.path === 'string'
              ? b.input.path
              : typeof b.input.file_path === 'string'
                ? b.input.file_path
                : ''
          const normInputPath = rawInputPath.replace(/\\/g, '/').replace(/^\.\//, '')
          const matchingChange = normInputPath
            ? changeBySnapshotOrTool.find((c) => {
                if (c.turnId !== msg.turnId) return false
                const normRel = c.relativePath.replace(/\\/g, '/').replace(/^\.\//, '')
                return normRel.endsWith(normInputPath) || normInputPath.endsWith(normRel)
              })
            : undefined
          currentTimeline.tools.push({
            id: b.id,
            name: b.name,
            input: b.input,
            status: res?.isError ? 'error' : 'done',
            output: res?.output,
            change: matchingChange
          })
        } else if (b.type === 'text' && b.text) {
          flushTimeline()
          fullTextContent += b.text
          const lastGroup = groups[groups.length - 1]
          if (lastGroup && lastGroup.type === 'text') {
            lastGroup.text += b.text
          } else {
            groups.push({
              type: 'text',
              key: `${msg.id}_text_${i}`,
              text: b.text
            })
          }
        }
      }
      flushTimeline()

      const turnChanges = isLastInTurn
        ? changeBySnapshotOrTool.filter((c) => c.turnId === msg.turnId)
        : []

      return (
        <div data-turn-anchor={msg.id} className="conversation-history-item"><AssistantResponse>
          {groups.map((group) =>
            group.type === 'timeline' ? (
              <ExecutionTimeline
                key={group.key}
                thinkingSegments={group.thinkingSegments}
                tools={group.tools}
                defaultOpen={false}
              />
            ) : (
              <StreamingMarkdown key={group.key} text={group.text} components={markdownComponents} />
            )
          )}

          {turnChanges.length > 0 && (
            <TurnRollbackBar turnId={msg.turnId} changes={turnChanges} />
          )}

          {isLastInTurn && (fullTextContent || totalToolCount > 0 || groups.length > 0) && (
            <footer className="assistant-response-actions">
              {fullTextContent && (
                <button
                  type="button"
                  onClick={() => onCopy(msg.id, fullTextContent)}
                  className="ea-focus lg-interactive flex items-center gap-1 px-2 py-1 rounded-md hover:bg-zinc-100 cursor-pointer"
                  style={{ color: isCopied ? 'var(--lg-blue)' : 'var(--lg-text-muted)' }}
                >
                  {isCopied ? (
                    <Check size={12} weight="bold" aria-hidden="true" />
                  ) : (
                    <Copy size={12} aria-hidden="true" />
                  )}
                  <span>{isCopied ? '已复制' : '复制'}</span>
                </button>
              )}
              <button
                type="button"
                disabled={isBusy}
                onClick={() => onRetry(msg.id)}
                className="ea-focus lg-interactive flex items-center gap-1 px-2 py-1 rounded-md hover:bg-zinc-100 cursor-pointer disabled:opacity-40"
                style={{ color: 'var(--lg-text-muted)' }}
                title="重新生成本轮回复"
              >
                <ArrowClockwise size={12} aria-hidden="true" />
                <span>重新生成</span>
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => onFork(msg.id)}
                className="ea-focus lg-interactive flex items-center gap-1 px-2 py-1 rounded-md hover:bg-zinc-100 cursor-pointer disabled:opacity-40"
                style={{ color: 'var(--lg-text-muted)' }}
                title="从此处开启一段新分支对话"
              >
                <GitFork size={12} aria-hidden="true" />
                <span>分支</span>
              </button>
            </footer>
          )}
        </AssistantResponse></div>
      )
    }

    return null
  }
)
HistoryMessageItem.displayName = 'HistoryMessageItem'

export const ChatCanvas: React.FC = () => {
  const {
    activeSession,
    workspaces,
    activeWorkspaceId,
    workspaceFiles,
    providers,
    agentPresets,
    acpState,
    codexAcpState,
    chatViewMode,
    agentStatus,
    pendingApproval,
    lastGoogleError,
    stepLimitReachedSessionId,
    clearError,
    bindFolderToActiveSession,
    unbindActiveSessionWorkspace,
    setSessionAgentPreset,
    setSettingsOpen,
    setDrawerOpen,
    openFilePreview,
    openPreviewUrl,
    showToast,
    setSessionEngine,
    queueComposerText,
    sendMessage,
    forkSession,
    retryMessage,
    connectAcp,
    hasLiveStream
  } = useAppStore(useShallow((state) => ({
    activeSession: state.activeSession,
    workspaces: state.workspaces,
    activeWorkspaceId: state.activeWorkspaceId,
    workspaceFiles: state.workspaceFiles,
    providers: state.providers,
    agentPresets: state.agentPresets,
    acpState: state.acpState,
    codexAcpState: state.codexAcpState,
    chatViewMode: state.chatViewMode,
    agentStatus: state.agentStatus,
    pendingApproval: state.pendingApproval,
    lastGoogleError: state.lastGoogleError,
    stepLimitReachedSessionId: state.stepLimitReachedSessionId,
    clearError: state.clearError,
    bindFolderToActiveSession: state.bindFolderToActiveSession,
    unbindActiveSessionWorkspace: state.unbindActiveSessionWorkspace,
    setSessionAgentPreset: state.setSessionAgentPreset,
    setSettingsOpen: state.setSettingsOpen,
    setDrawerOpen: state.setDrawerOpen,
    openFilePreview: state.openFilePreview,
    openPreviewUrl: state.openPreviewUrl,
    showToast: state.showToast,
    setSessionEngine: state.setSessionEngine,
    queueComposerText: state.queueComposerText,
    sendMessage: state.sendMessage,
    forkSession: state.forkSession,
    retryMessage: state.retryMessage,
    connectAcp: state.connectAcp,
    hasLiveStream: Boolean(state.liveStream)
  })))

  const isBusy = isRunBusy(agentStatus)

  const [planExpanded, setPlanExpanded] = useState(false)
  const [dismissedGuideMsgId, setDismissedGuideMsgId] = useState<string | null>(null)
  const [visibleMessageCount, setVisibleMessageCount] = useState(INITIAL_VISIBLE_MESSAGES)
  const pendingJumpMessageId = useAppStore((s) => s.pendingJumpMessageId)
  const scrollToBottomNonce = useAppStore((s) => s.scrollToBottomNonce)
  const clearPendingJumpMessage = useAppStore((s) => s.clearPendingJumpMessage)
  const taskPlan = activeSession?.taskPlan ?? []
  const taskPlanDone = taskPlan.filter((i) => i.status === 'done').length
  const taskPlanActive = taskPlan.find((i) => i.status === 'in_progress')

  const isCodexAcp = activeSession?.engineType === 'codex-acp'
  const isAntigravityAcp = activeSession?.engineType === 'antigravity-acp'
  const isAcp = isAntigravityAcp || isCodexAcp
  const currentAcpState = isCodexAcp ? codexAcpState : acpState
  const isLocked = Boolean(activeSession?.engineLocked || (activeSession?.messages.length ?? 0) > 0)

  const workspaceFileMap = useMemo(() => {
    const map = collectWorkspaceFileMap(workspaceFiles)
    for (const c of activeSession?.changes ?? []) {
      map.set(c.relativePath, c.relativePath)
      const base = c.relativePath.split('/').pop()
      if (base && !map.has(base)) map.set(base, c.relativePath)
    }
    return map
  }, [workspaceFiles, activeSession?.changes])

  const activeWs = workspaces.find((w) => w.id === activeWorkspaceId)

  const handleOpenLinkSafely = useCallback(
    (rawHref: string | undefined) => {
      const href = String(rawHref ?? '').trim()
      if (!href || href === '#') return

      if (/^https?:\/\//i.test(href)) {
        openPreviewUrl(href)
        return
      }
      if (/^mailto:/i.test(href)) {
        void window.api.shell.openExternal(href)
        return
      }

      // Normalize file:// or local relative paths without ever navigating the Electron window
      let candidate = href
      if (candidate.startsWith('file://')) {
        try {
          candidate = decodeURIComponent(new URL(candidate).pathname)
          if (/^\/[A-Za-z]:/.test(candidate)) {
            candidate = candidate.slice(1)
          }
        } catch {
          candidate = candidate.replace(/^file:\/+/i, '')
        }
      }
      // Strip #L12-L34 line suffixes
      const cleanPath = candidate.split('#')[0].replace(/\\/g, '/')
      const rootNorm = activeWs?.rootPath?.replace(/\\/g, '/').replace(/\/$/, '')
      let relPath = cleanPath
      let insideWorkspace = false
      if (rootNorm && cleanPath.toLowerCase().startsWith(`${rootNorm.toLowerCase()}/`)) {
        relPath = cleanPath.slice(rootNorm.length + 1)
        insideWorkspace = true
      } else if (!/^[A-Za-z]:\//.test(cleanPath) && !cleanPath.startsWith('/')) {
        insideWorkspace = Boolean(rootNorm)
      }

      const matchedRel = workspaceFileMap.get(relPath) ?? workspaceFileMap.get(relPath.split('/').pop() || '')
      const targetRel = matchedRel ?? (insideWorkspace ? relPath : null)
      if (targetRel && isPreviewableFilePath(targetRel)) {
        openFilePreview(targetRel)
        return
      }

      // .exe, Office docs, archives, or non-workspace files open directly via OS default app
      void window.api.shell
        .openPath(cleanPath, { workspaceId: activeWorkspaceId })
        .then((res) => {
          if (!res.ok) {
            showToast(res.error || '无法打开该链接目标', 2600)
          }
        })
    },
    [
      activeWs?.rootPath,
      activeWorkspaceId,
      workspaceFileMap,
      openPreviewUrl,
      openFilePreview,
      showToast
    ]
  )

  const markdownComponents = useMemo<Components>(
    () => ({
      a: ({ href, children }) => {
        const isHttp = Boolean(href && /^https?:\/\//i.test(href))
        return (
          <a
            href={href || '#'}
            onClick={(e) => {
              e.preventDefault()
              e.stopPropagation()
              handleOpenLinkSafely(href)
            }}
            className="inline cursor-pointer underline underline-offset-2 hover:opacity-80"
            style={{ color: 'var(--lg-blue)' }}
            title={
              isHttp
                ? `在右侧预览器中打开：${href}`
                : href
                  ? `点击预览或打开：${href}`
                  : undefined
            }
          >
            {children}
            {isHttp && (
              <ArrowSquareOut
                size={11}
                className="inline ml-0.5 -mt-0.5 shrink-0 opacity-70"
                aria-hidden="true"
              />
            )}
          </a>
        )
      },
      table: ({ children }) => (
        <div className="overflow-x-auto ea-scroll my-2.5 rounded-lg border" style={{ borderColor: 'var(--lg-border-hairline)' }}>
          <table className="!my-0 !border-0">{children}</table>
        </div>
      ),
      pre: ({ children }) => {
        const child = React.Children.toArray(children)[0]
        if (React.isValidElement<{ className?: string; children?: React.ReactNode }>(child)) {
          const rawCode = String(child.props.children ?? '').replace(/\n$/, '')
          const langMatch = /language-([^\s]+)/.exec(child.props.className || '')
          return <CodeBlock code={rawCode} language={langMatch?.[1]} />
        }
        return <pre>{children}</pre>
      },
      code: ({ className, children, ...props }) => {
        const raw = String(children ?? '').trim()
        const isBlock = Boolean(className) || raw.includes('\n')
        const matchedRel = !isBlock && raw ? workspaceFileMap.get(raw) : undefined
        if (matchedRel) {
          return (
            <button
              type="button"
              onClick={() => {
                if (isPreviewableFilePath(matchedRel)) {
                  openFilePreview(matchedRel)
                } else {
                  void window.api.shell.openPath(matchedRel, { workspaceId: activeWorkspaceId })
                }
              }}
              className="ea-mono inline-flex items-center px-1.5 py-0.5 mx-0.5 rounded-md text-xs font-medium cursor-pointer hover:opacity-80 transition-opacity align-baseline"
              style={{
                background: 'var(--lg-blue-soft)',
                color: 'var(--lg-blue)'
              }}
              title={isPreviewableFilePath(matchedRel) ? '点击在右侧预览器查看' : '点击使用系统程序打开'}
            >
              {raw}
            </button>
          )
        }
        return (
          <code className={className} {...props}>
            {children}
          </code>
        )
      }
    }),
    [
      workspaceFileMap,
      activeWorkspaceId,
      handleOpenLinkSafely,
      openFilePreview
    ]
  )

  const scrollRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const stickyToBottomRef = useRef(true)
  const lastFollowPosition = useRef<number | null>(null)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [showScrollBottom, setShowScrollBottom] = useState(false)
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null)

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
    }
  }, [])

  // Reset scroll tracking & use two-stage progressive mount (12 messages on first frame -> 48 on idle frame)
  // so switching between heavy Markdown conversations stays under 30ms instead of blocking for ~500ms.
  useEffect(() => {
    setVisibleMessageCount(FIRST_FRAME_VISIBLE_MESSAGES)
    stickyToBottomRef.current = true
    lastFollowPosition.current = null
    const el = scrollRef.current
    if (el) {
      el.scrollTop = el.scrollHeight
      lastFollowPosition.current = el.scrollTop
      setShowScrollBottom(false)
    }
    let cancelled = false
    const raf = requestAnimationFrame(() => {
      const timer = setTimeout(() => {
        if (cancelled) return
        startTransition(() => {
          setVisibleMessageCount((prev) =>
            prev < INITIAL_VISIBLE_MESSAGES ? INITIAL_VISIBLE_MESSAGES : prev
          )
        })
      }, 32)
      cleanupTimer = timer
    })
    let cleanupTimer: ReturnType<typeof setTimeout> | null = null
    return () => {
      cancelled = true
      cancelAnimationFrame(raf)
      if (cleanupTimer) clearTimeout(cleanupTimer)
    }
  }, [activeSession?.id, chatViewMode])

  useEffect(() => {
    const content = contentRef.current
    const viewport = scrollRef.current
    if (!content || !viewport) return
    let frame = 0
    const observer = new ResizeObserver(() => {
      if (!stickyToBottomRef.current || frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        if (!stickyToBottomRef.current || viewport.clientHeight === 0) return
        const previous = lastFollowPosition.current
        const distance = viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop
        if (previous !== null && viewport.scrollTop < previous - 12 && distance > 96) {
          stickyToBottomRef.current = false
          setShowScrollBottom(distance > 160)
          return
        }
        viewport.scrollTop = viewport.scrollHeight
        lastFollowPosition.current = viewport.scrollTop
      })
    })
    observer.observe(content)
    observer.observe(viewport)
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [activeSession?.id])

  const handleScroll = (): void => {
    const el = scrollRef.current
    if (!el) return
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight
    const nearBottom = distanceFromBottom <= 96
    stickyToBottomRef.current = nearBottom
    setShowScrollBottom(distanceFromBottom > 160)
  }

  // Whenever any message is sent (normal or slash), immediately re-engage bottom lock and scroll to latest.
  useEffect(() => {
    if (!scrollToBottomNonce) return
    stickyToBottomRef.current = true
    lastFollowPosition.current = null
    setShowScrollBottom(false)
    const raf = requestAnimationFrame(() => {
      const el = scrollRef.current
      if (!el) return
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      el.scrollTo({ top: el.scrollHeight, behavior: reduced ? 'auto' : 'smooth' })
      lastFollowPosition.current = el.scrollHeight
    })
    return () => cancelAnimationFrame(raf)
  }, [scrollToBottomNonce])

  const scrollToBottom = (): void => {
    const el = scrollRef.current
    if (!el) return
    stickyToBottomRef.current = true
    lastFollowPosition.current = null
    setShowScrollBottom(false)
    el.scrollTo({ top: el.scrollHeight, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  }

  const handleCopy = useCallback((msgId: string, content: string): void => {
    void navigator.clipboard.writeText(content)
    setCopiedMsgId(msgId)
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
    copyTimerRef.current = setTimeout(() => {
      setCopiedMsgId((prev) => (prev === msgId ? null : prev))
    }, 1500)
  }, [])

  const handleRetry = useCallback(
    (msgId: string): void => {
      void retryMessage(msgId)
    },
    [retryMessage]
  )

  const handleFork = useCallback(
    (msgId: string): void => {
      void forkSession(msgId)
    },
    [forkSession]
  )

  const totalUserModels = providers.reduce(
    (sum, p) => sum + (p.enabled ? p.models.filter((m) => m.enabled).length : 0),
    0
  )

  const messages = activeSession?.messages ?? []
  const hiddenMessageCount = Math.max(0, messages.length - visibleMessageCount)
  const visibleMessages = useMemo(
    () => (hiddenMessageCount > 0 ? messages.slice(hiddenMessageCount) : messages),
    [messages, hiddenMessageCount]
  )
  const activeQuestionGuide = useMemo(() => {
    if (isBusy || hasLiveStream || pendingApproval || messages.length === 0) return null
    const lastMsg = messages[messages.length - 1]
    if (!lastMsg || lastMsg.role !== 'assistant' || lastMsg.id === dismissedGuideMsgId) return null
    const text = lastMsg.blocks
      .filter((b) => b.type === 'text')
      .map((b) => (b.type === 'text' ? b.text : ''))
      .join('\n')
      .trim()
    const parsed = extractQuestionGuide(text)
    return parsed ? { messageId: lastMsg.id, guide: parsed } : null
  }, [isBusy, hasLiveStream, pendingApproval, messages, dismissedGuideMsgId])
  const chapterTurns = useMemo(() => {
    const items: Array<{ id: string; label: string }> = []
    for (const m of messages) {
      if (m.role !== 'user') continue
      if (m.blocks.every((b) => b.type === 'tool_result')) continue
      const textBlock = m.blocks.find((b) => b.type === 'text' && b.text.trim())
      const raw = textBlock && textBlock.type === 'text' ? textBlock.text.replace(/\s+/g, ' ').trim() : '图片消息'
      const label = raw.length > 20 ? `${raw.slice(0, 20)}…` : raw
      items.push({ id: m.id, label: `${String(items.length + 1).padStart(2, '0')} · ${label}` })
    }
    return items.slice(-18)
  }, [messages])

  const scrollToTurnAnchor = useCallback((msgId: string): void => {
    const idx = messages.findIndex((m) => m.id === msgId)
    if (idx >= 0 && idx < messages.length - visibleMessageCount) {
      setVisibleMessageCount(messages.length - idx + 6)
    }
    const tryScroll = (attempt = 0): void => {
      const container = scrollRef.current
      if (!container) return
      const target = container.querySelector<HTMLElement>(`[data-turn-anchor="${CSS.escape(msgId)}"]`)
      if (!target) {
        if (attempt < 4) {
          requestAnimationFrame(() => tryScroll(attempt + 1))
        }
        return
      }
      stickyToBottomRef.current = false
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' })
      target.classList.add('ea-jump-highlight')
      setTimeout(() => target.classList.remove('ea-jump-highlight'), 1800)
    }
    requestAnimationFrame(() => tryScroll(0))
  }, [messages, visibleMessageCount])

  useEffect(() => {
    if (!pendingJumpMessageId) return
    if (messages.some((m) => m.id === pendingJumpMessageId)) {
      scrollToTurnAnchor(pendingJumpMessageId)
      clearPendingJumpMessage()
    }
  }, [pendingJumpMessageId, messages, scrollToTurnAnchor, clearPendingJumpMessage])
  const changeBySnapshotOrTool = useMemo(
    () => activeSession?.changes ?? [],
    [activeSession?.changes]
  )
  const toolResultById = useMemo(() => {
    const map = new Map<string, { output: string; isError?: boolean }>()
    for (const m of messages) {
      for (const b of m.blocks) {
        if (b.type === 'tool_result') {
          map.set(b.toolCallId, { output: b.output, isError: b.isError })
        }
      }
    }
    return map
  }, [messages])

  const lastAssistantIdByTurn = useMemo(() => {
    const map = new Map<string, string>()
    for (const m of messages) {
      if (m.role === 'assistant') {
        map.set(m.turnId, m.id)
      }
    }
    return map
  }, [messages])

  const renderTraceView = (): React.ReactNode => {
    return (
      <div className="space-y-3 text-xs">
        {messages.map((msg, idx) => {
          const onlyToolResults = msg.blocks.every((b) => b.type === 'tool_result')
          if (msg.role === 'user' && onlyToolResults) return null

          if (msg.role === 'user') {
            const text = msg.blocks
              .filter((b) => b.type === 'text')
              .map((b) => (b.type === 'text' ? b.text : ''))
              .join('\n')
            return (
              <div
                key={msg.id}
                className="rounded-xl border p-3 space-y-1 bg-zinc-50/70"
                style={{ borderColor: 'var(--lg-border-hairline)' }}
              >
                <div className="flex items-center justify-between" style={{ color: 'var(--lg-text-muted)' }}>
                  <span className="font-semibold" style={{ color: '#111111' }}>
                    #{idx + 1} 用户输入
                  </span>
                  <span className="ea-tabular">{new Date(msg.createdAt).toLocaleTimeString()}</span>
                </div>
                <div className="whitespace-pre-wrap leading-relaxed" style={{ color: 'var(--lg-text-primary)' }}>
                  {text}
                </div>
              </div>
            )
          }

          const thinking = msg.blocks
            .filter((b) => b.type === 'thinking')
            .map((b) => (b.type === 'thinking' ? b.thinking : ''))
            .join('')
          const text = msg.blocks
            .filter((b) => b.type === 'text')
            .map((b) => (b.type === 'text' ? b.text : ''))
            .join('')
          const tools = msg.blocks.filter(
            (b): b is Extract<ContentBlock, { type: 'tool_call' }> => b.type === 'tool_call'
          )

          return (
            <div
              key={msg.id}
              className="lg-surface-card rounded-xl p-3.5 space-y-2.5"
            >
              <div className="flex items-center justify-between" style={{ color: 'var(--lg-text-muted)' }}>
                <span className="font-semibold" style={{ color: 'var(--lg-blue)' }}>
                  #{idx + 1} 助手执行 · {msg.modelId || '默认模型'}
                </span>
                <span className="ea-tabular">{new Date(msg.createdAt).toLocaleTimeString()}</span>
              </div>

              {thinking && (
                <div
                  className="p-2.5 rounded-lg border whitespace-pre-wrap leading-relaxed"
                  style={{
                    background: 'var(--lg-content-subtle)',
                    borderColor: 'var(--lg-border-hairline)',
                    color: 'var(--lg-text-secondary)'
                  }}
                >
                  <div className="font-medium mb-1" style={{ color: 'var(--lg-text-muted)' }}>
                    思考过程
                  </div>
                  {thinking}
                </div>
              )}

              {tools.map((tc) => {
                const friendly = formatToolAction(tc.name, tc.input)
                const res = toolResultById.get(tc.id)
                return (
                  <div
                    key={tc.id}
                    className="rounded-lg border overflow-hidden"
                    style={{ borderColor: 'var(--lg-border-hairline)' }}
                  >
                    <div
                      className="px-2.5 py-1.5 border-b flex items-center justify-between"
                      style={{
                        background: 'var(--lg-content-subtle)',
                        borderColor: 'var(--lg-border-hairline)'
                      }}
                    >
                      <span className="font-medium" style={{ color: 'var(--lg-text-primary)' }}>
                        {friendly.verb} {friendly.target}
                      </span>
                      <span
                        style={{
                          color: res?.isError ? 'var(--lg-danger)' : 'var(--lg-success)'
                        }}
                      >
                        {res?.isError ? '失败' : '完成'}
                      </span>
                    </div>
                    <div
                      className="p-2.5 space-y-1.5 ea-mono text-[11px]"
                      style={{ background: 'var(--lg-content-surface)' }}
                    >
                      <div style={{ color: 'var(--lg-text-muted)' }}>
                        入参：{JSON.stringify(tc.input)}
                      </div>
                      {res?.output && (
                        <pre
                          className="m-0 whitespace-pre-wrap break-words max-h-40 overflow-y-auto ea-scroll"
                          style={{ color: 'var(--lg-text-secondary)' }}
                        >
                          {res.output}
                        </pre>
                      )}
                    </div>
                  </div>
                )
              })}

              {text && (
                <div className="whitespace-pre-wrap leading-relaxed" style={{ color: 'var(--lg-text-primary)' }}>
                  {text}
                </div>
              )}
            </div>
          )
        })}
      </div>
    )
  }

  const isEmpty = messages.length === 0 && !hasLiveStream
  const acpReady = acpState?.status === 'connected' || acpState?.cliDetected

  return (
    <section data-empty={isEmpty} className="@container flex-1 flex flex-col min-w-0 min-h-0 relative chat-workspace overflow-hidden">
      {/* Crisp Conversation Header + Chat/Trace Toggle (shown when conversation has messages) */}
      {!isEmpty && activeSession && (
        <div
          className="chat-header shrink-0 border-b"
          style={{ borderColor: 'var(--lg-border-hairline)' }}
        >
          <div className="chat-column chat-header-content flex items-center justify-between gap-4">
            <h1
              className="text-sm font-semibold truncate tracking-tight min-w-0 flex-1"
              style={{ color: 'var(--lg-text-primary)' }}
              title={activeSession.title}
            >
              {activeSession.title}
            </h1>
            <div
              className="flex items-center gap-3 text-[11px] shrink-0 ea-tabular"
              style={{ color: 'var(--lg-text-muted)' }}
            >
              <button type="button" className="ea-focus chat-workspace-link flex min-w-0 max-w-[160px] items-center gap-1"
                onClick={() => activeWs?.rootPath ? setDrawerOpen(true, 'files') : void bindFolderToActiveSession()}>
                <FolderSimple size={12} className="shrink-0" aria-hidden="true" />
                <span className="truncate" title={activeWs?.rootPath ?? undefined}>
                  {activeWs?.rootPath ? activeWs.name : '绑定工作区'}
                </span>
              </button>
              <span className="shrink-0">{ENGINE_LABELS[activeSession.engineType]}</span>
              {isBusy && (
                <span role="status" className="ea-call-pill shrink-0">
                  <span className="ea-call-beacon" aria-hidden="true">
                    <span className="ea-call-beacon-core" />
                  </span>
                  <span className="ea-call-wave" aria-hidden="true">
                    <i /><i /><i />
                  </span>
                  <span>{agentStatus === 'executing_tools' ? '执行工具' : '响应中'}</span>
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Collapsible Externalized Task Progress Strip */}
      {!isEmpty && taskPlan.length > 0 && (
        <div
          className="shrink-0 px-5 sm:px-8 py-2 border-b"
          style={{
            background: 'var(--lg-content-subtle)',
            borderColor: 'var(--lg-border-hairline)'
          }}
        >
          <button
            type="button"
            onClick={() => setPlanExpanded((v) => !v)}
            className="ea-focus w-full flex items-center justify-between gap-3 text-xs cursor-pointer"
          >
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="font-semibold ea-tabular shrink-0"
                style={{ color: taskPlanDone === taskPlan.length ? '#15803D' : 'var(--lg-blue)' }}
              >
                任务进度 {taskPlanDone}/{taskPlan.length}
              </span>
              {taskPlanActive && (
                <span className="truncate" style={{ color: 'var(--lg-text-secondary)' }}>
                  · 正在执行：{taskPlanActive.title}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <div
                className="w-20 h-1.5 rounded-full overflow-hidden"
                style={{ background: 'var(--lg-border-hairline)' }}
              >
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${Math.round((taskPlanDone / Math.max(1, taskPlan.length)) * 100)}%`,
                    background: taskPlanDone === taskPlan.length ? '#15803D' : 'var(--lg-blue)'
                  }}
                />
              </div>
              <CaretDown
                size={12}
                className={`transition-transform duration-150 ${planExpanded ? 'rotate-180' : ''}`}
                style={{ color: 'var(--lg-text-muted)' }}
                aria-hidden="true"
              />
            </div>
          </button>

          {planExpanded && (
            <div className="mt-2 pt-2 border-t space-y-1 text-xs" style={{ borderColor: 'var(--lg-border-hairline)' }}>
              {taskPlan.map((item) => (
                <div key={item.id} className="flex items-center gap-2">
                  {item.status === 'done' ? (
                    <CheckCircle size={13} weight="fill" style={{ color: '#15803D' }} aria-hidden="true" />
                  ) : item.status === 'in_progress' ? (
                    <span className="w-3 h-3 rounded-full border-2 border-orange-600 border-t-transparent animate-spin shrink-0" />
                  ) : item.status === 'blocked' ? (
                    <WarningCircle size={13} style={{ color: 'var(--lg-danger)' }} aria-hidden="true" />
                  ) : (
                    <Circle size={13} style={{ color: 'var(--lg-text-muted)' }} aria-hidden="true" />
                  )}
                  <span
                    className={item.status === 'done' ? 'line-through opacity-60' : 'font-medium'}
                    style={{ color: 'var(--lg-text-primary)' }}
                  >
                    {item.title}
                  </span>
                  {item.note && (
                    <span className="truncate" style={{ color: 'var(--lg-text-muted)' }}>
                      — {item.note}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Scrollable Feed / Calm Welcome Launchpad */}
      <div className="chat-feed relative flex-1 min-h-0 flex flex-col">
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          onWheel={(event) => {
            if (event.deltaY < 0) stickyToBottomRef.current = false
          }}
          className="chat-scroll flex-1 overflow-y-auto ea-scroll"
        >
          <div
            ref={contentRef}
            key={activeSession?.id ?? 'empty'}
            className={isEmpty ? 'chat-column chat-welcome' : 'chat-column chat-transcript'}
          >
            {isEmpty && (
              <div className="space-y-6 lg-msg-enter">
                {/* Clean Editorial Greeting */}
                <div className="flex items-center gap-3.5">
                  <div
                    className="w-11 h-11 rounded-2xl flex items-center justify-center border bg-white p-1.5 shrink-0"
                    style={{
                      borderColor: 'var(--lg-border-hairline)',
                      boxShadow: 'var(--lg-shadow-sm)'
                    }}
                  >
                    <img
                      src={appIconUrl}
                      alt="Ethan's Agent"
                      className="w-full h-full object-contain"
                    />
                  </div>
                  <div className="min-w-0">
                    <h1
                      className="chat-welcome-title"
                      style={{ color: 'var(--lg-text-primary)' }}
                    >
                      有什么我可以帮你的？
                    </h1>
                  </div>
                </div>

                {/* Unified Cohesive Session Setup Card (Engine + Persona + Workspace) */}
                <div
                  className="chat-session-setup rounded-2xl p-4 space-y-3.5"
                >
                  {/* Row 1: Engine Switcher + Live Readiness */}
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div
                      className="relative inline-grid grid-cols-3 p-0.5 rounded-lg border w-[360px] max-w-full shrink-0"
                      style={{
                        background: 'var(--lg-content-pill)',
                        borderColor: 'var(--lg-border-hairline)'
                      }}
                      role="tablist"
                      aria-label="选择对话引擎"
                    >
                      <div
                        aria-hidden="true"
                        className="lg-tab-pill absolute top-0.5 bottom-0.5 left-0.5 rounded-md bg-white pointer-events-none"
                        style={{
                          width: 'calc((100% - 4px) / 3)',
                          transform: isAntigravityAcp
                            ? 'translateX(0%)'
                            : isCodexAcp
                              ? 'translateX(100%)'
                              : 'translateX(200%)',
                          boxShadow: 'var(--lg-shadow-xs)'
                        }}
                      />
                      <button
                        type="button"
                        role="tab"
                        aria-selected={isAntigravityAcp}
                        disabled={isLocked}
                        onClick={() => void setSessionEngine('antigravity-acp')}
                        className="ea-focus relative z-10 h-7 px-2 rounded-md flex items-center justify-center gap-1.5 text-xs font-medium cursor-pointer disabled:cursor-not-allowed transition-colors"
                        style={{ color: isAntigravityAcp ? 'var(--lg-text-primary)' : 'var(--lg-text-muted)' }}
                      >
                        <span
                          className="w-1.5 h-1.5 rounded-full shrink-0"
                          style={{ background: isAntigravityAcp ? 'var(--lg-blue)' : 'var(--lg-border-strong)' }}
                        />
                        <span className="truncate">Google 反重力</span>
                      </button>

                      <button
                        type="button"
                        role="tab"
                        aria-selected={isCodexAcp}
                        disabled={isLocked}
                        onClick={() => void setSessionEngine('codex-acp')}
                        className="ea-focus relative z-10 h-7 px-2 rounded-md flex items-center justify-center gap-1.5 text-xs font-medium cursor-pointer disabled:cursor-not-allowed transition-colors"
                        style={{ color: isCodexAcp ? 'var(--lg-text-primary)' : 'var(--lg-text-muted)' }}
                      >
                        <span
                          className="w-1.5 h-1.5 rounded-full shrink-0"
                          style={{ background: isCodexAcp ? 'var(--lg-blue)' : 'var(--lg-border-strong)' }}
                        />
                        <span className="truncate">Codex</span>
                      </button>

                      <button
                        type="button"
                        role="tab"
                        aria-selected={!isAcp}
                        disabled={isLocked}
                        onClick={() => void setSessionEngine('third-party-api')}
                        className="ea-focus relative z-10 h-7 px-2 rounded-md flex items-center justify-center gap-1.5 text-xs font-medium cursor-pointer disabled:cursor-not-allowed transition-colors"
                        style={{ color: !isAcp ? 'var(--lg-text-primary)' : 'var(--lg-text-muted)' }}
                      >
                        <span
                          className="w-1.5 h-1.5 rounded-full shrink-0"
                          style={{ background: !isAcp ? 'var(--lg-ink)' : 'var(--lg-border-strong)' }}
                        />
                        <span className="truncate">自定义 API</span>
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5 text-xs" style={{ color: 'var(--lg-text-muted)' }}>
                      {isAcp ? (
                        currentAcpState?.status === 'connected' ? (
                          <>
                            <span className="w-1.5 h-1.5 rounded-full" style={{ background: 'var(--lg-blue)' }} />
                            <span>{isCodexAcp ? '已连接本机 Codex ACP' : '已连接本机反重力'}</span>
                          </>
                        ) : currentAcpState?.status === 'connecting' ? (
                          <>
                            <span className="w-1.5 h-1.5 rounded-full lg-pulse-dot" style={{ background: 'var(--lg-blue)' }} />
                            <span>正在连接...</span>
                          </>
                        ) : currentAcpState?.cliDetected || (!isCodexAcp && acpReady) ? (
                          <>
                            <span className="w-1.5 h-1.5 rounded-full" style={{ background: 'var(--lg-ink)' }} />
                            <span>发消息时自动连接</span>
                          </>
                        ) : (
                          <>
                            <span>未检测到组件</span>
                            <button
                              type="button"
                              onClick={() => setSettingsOpen(true, 'acp')}
                              className="cursor-pointer font-medium hover:underline"
                              style={{ color: 'var(--lg-blue)' }}
                            >
                              去配置
                            </button>
                          </>
                        )
                      ) : totalUserModels > 0 ? (
                        <>
                          <span className="w-1.5 h-1.5 rounded-full" style={{ background: '#111111' }} />
                          <span>已就绪 {totalUserModels} 个模型</span>
                        </>
                      ) : (
                        <>
                          <span>尚未配置 API 密钥</span>
                          <button
                            type="button"
                            onClick={() => setSettingsOpen(true, 'providers')}
                            className="cursor-pointer font-medium hover:underline"
                            style={{ color: 'var(--lg-blue)' }}
                          >
                            去添加
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Row 2: Persona Selector */}
                  {agentPresets.length > 0 && (
                    <div
                      className="pt-3 border-t flex flex-wrap items-center gap-1.5"
                      style={{ borderColor: 'var(--lg-border-hairline)' }}
                    >
                      <span
                        className="inline-flex items-center gap-1 text-[11px] font-medium mr-1"
                        style={{ color: 'var(--lg-text-muted)' }}
                      >
                        <Robot size={12} aria-hidden="true" />
                        <span>角色</span>
                      </span>
                      {agentPresets.slice(0, 5).map((preset) => {
                        const selected =
                          (activeSession?.agentPresetId ?? 'agent-general') === preset.id
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => void setSessionAgentPreset(preset.id)}
                            className="ea-focus lg-interactive h-6.5 px-2.5 rounded-lg border text-xs font-medium cursor-pointer"
                            style={{
                              background: selected ? 'var(--lg-blue)' : 'var(--lg-content-surface)',
                              borderColor: selected ? 'var(--lg-blue)' : 'var(--lg-border-hairline)',
                              color: selected ? '#FFFFFF' : 'var(--lg-text-secondary)'
                            }}
                            title={preset.description}
                          >
                            {preset.name}
                          </button>
                        )
                      })}
                    </div>
                  )}

                  {/* Row 3: Workspace Folder Binding */}
                  <div
                    className="pt-3 border-t flex items-center justify-between gap-2 text-xs"
                    style={{ borderColor: 'var(--lg-border-hairline)' }}
                  >
                    <div className="flex items-center gap-2 min-w-0" style={{ color: 'var(--lg-text-secondary)' }}>
                      <FolderOpen
                        size={14}
                        className="shrink-0"
                        style={{ color: activeWs?.rootPath ? 'var(--lg-blue)' : 'var(--lg-text-muted)' }}
                        aria-hidden="true"
                      />
                      {activeWs?.rootPath ? (
                        <span className="truncate" title={activeWs.rootPath}>
                          工作区：<strong style={{ color: '#111111' }}>{activeWs.name}</strong>
                        </span>
                      ) : (
                        <span style={{ color: 'var(--lg-text-muted)' }}>
                          未绑定本地目录（纯对话模式）
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {activeWs?.rootPath ? (
                        <>
                          <button
                            type="button"
                            onClick={() => setDrawerOpen(true, 'files')}
                            className="cursor-pointer hover:underline font-medium"
                            style={{ color: 'var(--lg-blue)' }}
                          >
                            浏览文件
                          </button>
                          <button
                            type="button"
                            onClick={() => void bindFolderToActiveSession()}
                            className="cursor-pointer hover:underline"
                            style={{ color: 'var(--lg-text-secondary)' }}
                          >
                            更换
                          </button>
                          <button
                            type="button"
                            onClick={() => void unbindActiveSessionWorkspace()}
                            className="cursor-pointer hover:underline"
                            style={{ color: 'var(--lg-text-muted)' }}
                          >
                            解绑
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void bindFolderToActiveSession()}
                          className="ea-focus px-2.5 py-1 rounded-lg border bg-white hover:bg-zinc-50 cursor-pointer font-medium"
                          style={{
                            borderColor: 'var(--lg-border-hairline)',
                            color: 'var(--lg-text-primary)'
                          }}
                        >
                          绑定本地文件夹
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* 30-second Onboarding Checklist */}
                <OnboardingCard />

                {/* 3 Clickable Starter Cards */}
                <div className="flex flex-wrap gap-2">
                  {STARTER_PROMPTS.map((item) => {
                    const Icon = item.icon
                    return (
                      <button
                        key={item.title}
                        type="button"
                        disabled={isBusy}
                        onClick={() => queueComposerText(item.prompt)}
                        className="ea-focus lg-interactive chat-starter cursor-pointer disabled:opacity-50"
                      >
                        <Icon size={15} aria-hidden="true" />
                        <span>{item.title}</span>
                      </button>
                    )
                  })}
                </div>

                {isAcp && currentAcpState?.error && (
                  <GoogleErrorCard error={currentAcpState.error} compact />
                )}
              </div>
            )}

            {!isEmpty &&
              (chatViewMode === 'trace' ? (
                renderTraceView()
              ) : (
                <>
                  {hiddenMessageCount > 0 && (
                    <div className="flex items-center justify-center gap-2 py-2">
                      <button
                        type="button"
                        onClick={() => setVisibleMessageCount((c) => c + EXPAND_MESSAGES_STEP)}
                        className="ea-focus h-7 px-3 rounded-full border text-xs font-medium cursor-pointer transition-colors hover:bg-slate-50"
                        style={{
                          background: 'var(--lg-content-surface)',
                          borderColor: 'var(--lg-border-hairline)',
                          color: 'var(--lg-text-secondary)'
                        }}
                      >
                        展开更早的 {Math.min(EXPAND_MESSAGES_STEP, hiddenMessageCount)} 条消息（共折叠 {hiddenMessageCount} 条）
                      </button>
                      <button
                        type="button"
                        onClick={() => setVisibleMessageCount(messages.length)}
                        className="ea-focus h-7 px-2.5 rounded-full text-xs cursor-pointer hover:underline"
                        style={{ color: 'var(--lg-blue)' }}
                      >
                        全部展开
                      </button>
                    </div>
                  )}
                  {visibleMessages.map((msg) => (
                    <HistoryMessageItem
                      key={msg.id}
                      msg={msg}
                      toolResultById={toolResultById}
                      changeBySnapshotOrTool={changeBySnapshotOrTool}
                      isLastInTurn={lastAssistantIdByTurn.get(msg.turnId) === msg.id}
                      isCopied={copiedMsgId === msg.id}
                      isBusy={isBusy}
                      markdownComponents={markdownComponents}
                      onCopy={handleCopy}
                      onRetry={handleRetry}
                      onFork={handleFork}
                    />
                  ))}
                </>
              ))}

            {hasLiveStream && <LiveAssistantResponse components={markdownComponents} busy={isBusy} />}

            {/* Decoupled Approval Card — Always visible even if liveStream is null */}
            {pendingApproval && <ApprovalCard request={pendingApproval} />}

            {/* Step Limit Reached — One-Click Resume Strip */}
            {!hasLiveStream && !isBusy && activeSession && stepLimitReachedSessionId === activeSession.id && (
              <div
                className="rounded-xl border px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs bg-zinc-50/70"
                style={{ borderColor: 'var(--lg-border-hairline)' }}
              >
                <span style={{ color: 'var(--lg-text-secondary)' }}>
                  本轮已达到单次最大执行步数，当前上下文与进度已保留。
                </span>
                <button
                  type="button"
                  onClick={() => void sendMessage('请从刚才的断点继续完成剩余步骤，不要重复已完成的工作。')}
                  className="ea-focus lg-blue-btn h-7 px-3 rounded-lg inline-flex items-center gap-1.5 font-medium cursor-pointer shrink-0"
                >
                  <Play size={11} weight="fill" aria-hidden="true" />
                  <span>继续执行</span>
                </button>
              </div>
            )}

            {/* Unified Google RPC Error Card with One-Click Recovery */}
            {lastGoogleError && (
              <GoogleErrorCard
                error={lastGoogleError}
                onDismiss={clearError}
                retryLabel={
                  (lastGoogleError.source === 'antigravity-acp' ||
                    lastGoogleError.source === 'codex-acp') &&
                  (lastGoogleError.status === 'DEADLINE_EXCEEDED' ||
                    lastGoogleError.status === 'UNAVAILABLE')
                    ? '重连并继续'
                    : '重试'
                }
                onRetry={
                  !isBusy
                    ? () => {
                        clearError()
                        void (async () => {
                          if (isAcp && currentAcpState?.status !== 'connected') {
                            await connectAcp(isCodexAcp ? 'codex-acp' : 'antigravity-acp')
                          }
                          const lastUserIdx = (() => {
                            for (let i = messages.length - 1; i >= 0; i--) {
                              if (
                                messages[i].role === 'user' &&
                                messages[i].blocks.some((b) => b.type === 'text')
                              ) {
                                return i
                              }
                            }
                            return -1
                          })()
                          const lastAssistantAfterUser =
                            lastUserIdx >= 0
                              ? [...messages.slice(lastUserIdx + 1)]
                                  .reverse()
                                  .find((m) => m.role === 'assistant')
                              : [...messages].reverse().find((m) => m.role === 'assistant')
                          if (lastAssistantAfterUser) {
                            await retryMessage(lastAssistantAfterUser.id)
                          } else if (lastUserIdx >= 0) {
                            await retryMessage('')
                          }
                        })()
                      }
                    : undefined
                }
              />
            )}
          </div>
        </div>

        {/* Spatial 2px Chapter Ticks (Zero-Scrollbar Turn Navigation) */}
        {!isEmpty && chatViewMode === 'chat' && chapterTurns.length >= 2 && (
          <nav className="chapter-ticks" aria-label="对话轮次定位">
            {chapterTurns.map((turn, idx) => (
              <button
                key={turn.id}
                type="button"
                className="chapter-tick"
                data-active={idx === chapterTurns.length - 1 ? 'true' : undefined}
                data-label={turn.label}
                aria-label={turn.label}
                onClick={() => scrollToTurnAnchor(turn.id)}
              />
            ))}
          </nav>
        )}

        {/* Crisp Floating Scroll-To-Bottom Pill */}
        {showScrollBottom && (
          <button
            type="button"
            onClick={scrollToBottom}
            aria-label="滚动至最新消息"
            className="lg-surface-card lg-interactive lg-toast-enter absolute bottom-3 right-6 z-30 h-8 px-3 rounded-full flex items-center gap-1.5 text-xs font-medium cursor-pointer hover:bg-zinc-50"
            style={{ color: 'var(--lg-text-primary)' }}
          >
            <ArrowDown size={12} weight="bold" aria-hidden="true" />
            <span>回到最新</span>
          </button>
        )}
      </div>

      {activeQuestionGuide && (
        <QuestionGuideCard
          guide={activeQuestionGuide.guide}
          messageId={activeQuestionGuide.messageId}
          disabled={isBusy}
          onDismiss={() => setDismissedGuideMsgId(activeQuestionGuide.messageId)}
          onSubmit={(answer) => {
            setDismissedGuideMsgId(activeQuestionGuide.messageId)
            void sendMessage(answer)
          }}
        />
      )}

      <InlineActionStrip />

      <Composer key={[activeSession?.id, activeWorkspaceId, activeSession?.engineType].join(':')} />
    </section>
  )
}
