import React, { useEffect, useRef, useState } from 'react'
import {
  BookOpen,
  CaretDown,
  CaretRight,
  FilePlus,
  FileText,
  Globe,
  MagnifyingGlass,
  PencilSimple,
  TerminalWindow,
  WarningCircle,
  Wrench
} from '@phosphor-icons/react'
import type { FileChangeRecord } from '../../../shared/types/agent'
import type { LiveThinkingSegment } from '../../stores/appStore'
import { useAppStore } from '../../stores/appStore'
import { buildTimelineSummary, formatToolAction, type ToolIconKind } from '../../utils/tool-labels'
import { AnsiText } from './AnsiText'

export interface TimelineToolEntry {
  id: string
  name: string
  input: Record<string, unknown>
  status: 'running' | 'done' | 'error'
  output?: string
  durationMs?: number
  change?: FileChangeRecord
}

interface ExecutionTimelineProps {
  thinking?: string
  thinkingSegments?: LiveThinkingSegment[]
  tools: TimelineToolEntry[]
  streaming?: boolean
  waitingFirstToken?: boolean
  startedAt?: number
  ttftMs?: number
  hasAnswerText?: boolean
  defaultOpen?: boolean
}

function renderStepIcon(kind: ToolIconKind, isError?: boolean): React.ReactNode {
  if (isError) {
    return <WarningCircle size={13} style={{ color: 'var(--lg-danger)' }} aria-hidden="true" />
  }
  const color = 'var(--lg-text-muted)'
  if (kind === 'file-create') return <FilePlus size={13} style={{ color }} aria-hidden="true" />
  if (kind === 'file-edit') return <PencilSimple size={13} style={{ color }} aria-hidden="true" />
  if (kind === 'file-read') return <FileText size={13} style={{ color }} aria-hidden="true" />
  if (kind === 'search') return <MagnifyingGlass size={13} style={{ color }} aria-hidden="true" />
  if (kind === 'terminal') return <TerminalWindow size={13} style={{ color }} aria-hidden="true" />
  if (kind === 'web') return <Globe size={13} style={{ color }} aria-hidden="true" />
  if (kind === 'memory') return <BookOpen size={13} style={{ color }} aria-hidden="true" />
  return <Wrench size={13} style={{ color }} aria-hidden="true" />
}

function formatDuration(ms?: number): string {
  if (typeof ms !== 'number' || ms <= 0) return ''
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)}s`
  return `${Math.round(ms)}ms`
}

function formatTtft(ms?: number): string {
  if (typeof ms !== 'number' || ms < 0) return ''
  if (ms >= 1000) return `首字 ${(ms / 1000).toFixed(1)}s`
  return `首字 ${Math.max(1, Math.round(ms))}ms`
}

export const ExecutionTimeline: React.FC<ExecutionTimelineProps> = ({
  thinking,
  thinkingSegments,
  tools,
  streaming,
  waitingFirstToken,
  startedAt,
  ttftMs,
  hasAnswerText,
  defaultOpen = false
}) => {
  const openDiffSnapshot = useAppStore((s) => s.openDiffSnapshot)
  const [groupOpen, setGroupOpen] = useState(defaultOpen)
  const [expandedThinkingIds, setExpandedThinkingIds] = useState<Record<string, boolean>>({})
  const [expandedToolIds, setExpandedToolIds] = useState<Record<string, boolean>>({})
  const [waitElapsedMs, setWaitElapsedMs] = useState(0)
  const liveThinkingScrollRef = useRef<HTMLDivElement>(null)

  // Live timer while waiting for the very first token
  useEffect(() => {
    if (!waitingFirstToken || !startedAt) {
      setWaitElapsedMs(0)
      return
    }
    setWaitElapsedMs(Math.max(0, Date.now() - startedAt))
    const timer = setInterval(() => {
      setWaitElapsedMs(Math.max(0, Date.now() - startedAt))
    }, 100)
    return () => clearInterval(timer)
  }, [waitingFirstToken, startedAt])

  // Normalize thinking into ordered segments (supports intermediate thinking between tool calls)
  const normalizedSegments: LiveThinkingSegment[] =
    thinkingSegments && thinkingSegments.length > 0
      ? thinkingSegments.filter((seg) => seg.text.trim().length > 0)
      : thinking && thinking.trim()
        ? [
            {
              id: 'think_single',
              text: thinking,
              startedAt: startedAt ?? 0,
              afterToolCount: 0
            }
          ]
        : []

  const hasThinking = normalizedSegments.length > 0
  const activeThinkingSeg =
    streaming && !hasAnswerText && normalizedSegments.length > 0
      ? normalizedSegments[normalizedSegments.length - 1]
      : null
  const isActivelyThinking = Boolean(activeThinkingSeg && !activeThinkingSeg.endedAt)

  // Keep the live thinking box gently pinned to its latest line while streaming
  useEffect(() => {
    if (!isActivelyThinking) return
    const el = liveThinkingScrollRef.current
    if (el) {
      el.scrollTop = el.scrollHeight
    }
  }, [isActivelyThinking, activeThinkingSeg?.text])

  if (waitingFirstToken && !hasThinking && tools.length === 0) {
    return (
      <div className="flex items-center gap-2 py-1 text-xs lg-msg-enter" style={{ color: 'var(--lg-text-muted)' }}>
        <span
          className="w-1.5 h-1.5 rounded-full lg-pulse-dot shrink-0"
          style={{ background: 'var(--lg-blue)' }}
        />
        <span className="font-medium" style={{ color: 'var(--lg-text-secondary)' }}>
          正在等待模型响应…
        </span>
        {waitElapsedMs >= 200 && (
          <span className="ea-tabular text-[11px]" style={{ color: 'var(--lg-text-muted)' }}>
            {(waitElapsedMs / 1000).toFixed(1)}s
          </span>
        )}
      </div>
    )
  }

  if (!hasThinking && tools.length === 0) return null

  const totalDurationMs = tools.reduce((sum, t) => sum + (t.durationMs ?? 0), 0)
  const summaryTitle = buildTimelineSummary({
    hasThinking,
    tools,
    isLive: streaming
  })

  const toggleTool = (id: string): void => {
    setExpandedToolIds((prev) => ({ ...prev, [id]: !prev[id] }))
  }

  const toggleThinking = (id: string, currentlyOpen: boolean): void => {
    setExpandedThinkingIds((prev) => ({ ...prev, [id]: !currentlyOpen }))
  }

  // Interleave thinking segments and tools by real chronological position (afterToolCount)
  type TimelineNode =
    | { kind: 'thinking'; segment: LiveThinkingSegment; index: number }
    | { kind: 'tool'; tool: TimelineToolEntry }

  const interleavedNodes: TimelineNode[] = []
  let segCursor = 0
  for (let toolIdx = 0; toolIdx <= tools.length; toolIdx++) {
    while (
      segCursor < normalizedSegments.length &&
      normalizedSegments[segCursor].afterToolCount <= toolIdx
    ) {
      interleavedNodes.push({
        kind: 'thinking',
        segment: normalizedSegments[segCursor],
        index: segCursor
      })
      segCursor++
    }
    if (toolIdx < tools.length) {
      interleavedNodes.push({ kind: 'tool', tool: tools[toolIdx] })
    }
  }
  while (segCursor < normalizedSegments.length) {
    interleavedNodes.push({
      kind: 'thinking',
      segment: normalizedSegments[segCursor],
      index: segCursor
    })
    segCursor++
  }

  return (
    <div className="space-y-1.5 text-xs lg-msg-enter min-w-0 max-w-full">
      {/* Whisper-Quiet Borderless Summary Row */}
      <button
        type="button"
        onClick={() => setGroupOpen(!groupOpen)}
        aria-expanded={groupOpen}
        className="ea-focus inline-flex items-center gap-1.5 py-0.5 pl-1 cursor-pointer hover:opacity-80 transition-opacity"
        style={{ color: 'var(--lg-text-muted)' }}
      >
        {streaming && (
          <span className="w-3.5 h-3.5 flex items-center justify-center shrink-0">
            <span
              className="w-1.5 h-1.5 rounded-full lg-pulse-dot"
              style={{ background: 'var(--lg-blue)' }}
            />
          </span>
        )}
        <span className="font-medium" style={{ color: 'var(--lg-text-secondary)' }}>
          {summaryTitle}
        </span>
        {typeof ttftMs === 'number' && ttftMs >= 0 && (
          <span
            className="ea-tabular px-1.5 py-0.5 rounded-md text-[11px]"
            style={{ background: 'var(--lg-content-subtle)', color: 'var(--lg-text-muted)' }}
          >
            {formatTtft(ttftMs)}
          </span>
        )}
        {totalDurationMs > 0 && (
          <span className="ea-tabular" style={{ color: 'var(--lg-text-muted)' }}>
            {formatDuration(totalDurationMs)}
          </span>
        )}
        <CaretDown
          size={11}
          className={`transition-transform duration-200 ${groupOpen ? 'rotate-0' : '-rotate-90'}`}
          aria-hidden="true"
        />
      </button>

      {/* Thin Vertical Hairline Timeline */}
      <div className="lg-accordion" data-open={groupOpen}>
        <div className="lg-accordion-inner">
          <div
            className="ml-1.5 pl-3.5 border-l space-y-1.5 py-1.5"
            style={{ borderColor: '#E4E4E7' }}
          >
            {interleavedNodes.map((node) => {
              if (node.kind === 'thinking') {
                const seg = node.segment
                const isThisLive = Boolean(isActivelyThinking && activeThinkingSeg?.id === seg.id)
                // Default collapsed — only expand when user explicitly clicks
                const isOpen = Boolean(expandedThinkingIds[seg.id])
                const segDuration =
                  seg.endedAt && seg.startedAt > 0 ? Math.max(0, seg.endedAt - seg.startedAt) : 0
                const label = isThisLive
                  ? node.index > 0
                    ? '继续思考中'
                    : '思考中'
                  : node.index > 0
                    ? '中间思考'
                    : '已思考'

                return (
                  <div key={seg.id} className="space-y-1">
                    <button
                      type="button"
                      onClick={() => toggleThinking(seg.id, isOpen)}
                      className="ea-focus flex items-center gap-1.5 py-0.5 cursor-pointer hover:text-zinc-900 transition-colors"
                      style={{ color: 'var(--lg-text-muted)' }}
                    >
                      <span className="w-4 h-4 shrink-0 flex items-center justify-center">
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${isThisLive ? 'lg-pulse-dot' : ''}`}
                          style={{ background: isThisLive ? 'var(--lg-blue)' : '#D4D4D8' }}
                        />
                      </span>
                      <span style={{ color: isThisLive ? 'var(--lg-text-secondary)' : undefined }}>
                        {label}
                      </span>
                      {segDuration >= 300 && (
                        <span className="ea-tabular text-[11px]">{formatDuration(segDuration)}</span>
                      )}
                      <CaretRight
                        size={10}
                        className={`transition-transform duration-150 ${isOpen ? 'rotate-90' : ''}`}
                        aria-hidden="true"
                      />
                    </button>
                    <div className="lg-accordion" data-open={isOpen}>
                      <div className="lg-accordion-inner">
                        <div
                          ref={isThisLive ? liveThinkingScrollRef : undefined}
                          className={`pl-3 pr-2.5 py-2 rounded-lg whitespace-pre-wrap leading-relaxed text-[12px] ${
                            isThisLive ? 'max-h-44 overflow-y-auto ea-no-scrollbar' : 'max-h-72 overflow-y-auto ea-scroll'
                          }`}
                          style={{
                            background: 'var(--lg-content-subtle)',
                            color: 'var(--lg-text-secondary)'
                          }}
                        >
                          {seg.text}
                          {isThisLive && <span className="lg-caret-blink" aria-hidden="true" />}
                        </div>
                      </div>
                    </div>
                  </div>
                )
              }

              const tool = node.tool
              const friendly = formatToolAction(tool.name, tool.input)
              const expanded = Boolean(expandedToolIds[tool.id])
              const isRunning = tool.status === 'running'
              const isError = tool.status === 'error'
              return (
                <div key={tool.id} className="space-y-1 min-w-0">
                  <div className="flex items-center justify-between gap-3 py-0.5 group min-w-0">
                    <button
                      type="button"
                      onClick={() => toggleTool(tool.id)}
                      className="ea-focus flex items-center gap-2 min-w-0 flex-1 overflow-hidden text-left cursor-pointer hover:opacity-85"
                    >
                      <span className="w-4 h-4 shrink-0 flex items-center justify-center">
                        {isRunning ? (
                          <span
                            className="w-2 h-2 rounded-full lg-pulse-dot"
                            style={{ background: 'var(--lg-blue)' }}
                          />
                        ) : (
                          renderStepIcon(friendly.iconKind, isError)
                        )}
                      </span>
                      <span
                        className={
                          friendly.target
                            ? 'shrink-0 max-w-[45%] truncate'
                            : 'truncate min-w-0 flex-1'
                        }
                        style={{ color: 'var(--lg-text-secondary)' }}
                        title={friendly.verb}
                      >
                        {friendly.verb}
                      </span>
                      {friendly.target && (
                        <span
                          className="ea-mono truncate min-w-0 flex-1"
                          style={{ color: 'var(--lg-text-primary)' }}
                          title={friendly.target}
                        >
                          {friendly.target}
                        </span>
                      )}
                    </button>

                    <div className="flex items-center gap-2.5 shrink-0 ea-tabular">
                      {tool.change && !tool.change.undone && (
                        <button
                          type="button"
                          onClick={() => openDiffSnapshot(tool.change!.snapshotId)}
                          className="ea-mono font-medium cursor-pointer hover:underline"
                          title="在右侧查看该文件改动详情"
                        >
                          <span style={{ color: 'var(--lg-success)' }}>+{tool.change.additions}</span>
                          {tool.change.deletions > 0 && (
                            <span className="ml-1" style={{ color: 'var(--lg-danger)' }}>
                              -{tool.change.deletions}
                            </span>
                          )}
                        </button>
                      )}
                      {tool.change?.undone && (
                        <span style={{ color: 'var(--lg-text-muted)' }}>已撤回</span>
                      )}
                      {typeof tool.durationMs === 'number' && tool.durationMs > 0 && (
                        <span style={{ color: 'var(--lg-text-muted)' }}>
                          {formatDuration(tool.durationMs)}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => toggleTool(tool.id)}
                        className="cursor-pointer p-0.5 rounded hover:bg-zinc-100"
                        style={{ color: 'var(--lg-text-muted)' }}
                        aria-label="展开步骤详情"
                      >
                        <CaretRight
                          size={10}
                          className={`transition-transform duration-150 ${expanded ? 'rotate-90' : ''}`}
                          aria-hidden="true"
                        />
                      </button>
                    </div>
                  </div>

                  <div className="lg-accordion" data-open={expanded}>
                    <div className="lg-accordion-inner">
                      <div
                        className="rounded-lg border px-3 py-2 ea-mono text-[11px] leading-relaxed overflow-x-auto max-h-56 overflow-y-auto ea-scroll"
                        style={{
                          background: 'var(--lg-content-subtle)',
                          borderColor: 'var(--lg-border-hairline)',
                          color: 'var(--lg-text-secondary)'
                        }}
                      >
                        <pre className="m-0 whitespace-pre-wrap break-words">
                          {tool.output ? <AnsiText text={tool.output} /> : '(等待输出...)'}
                        </pre>
                      </div>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
}
