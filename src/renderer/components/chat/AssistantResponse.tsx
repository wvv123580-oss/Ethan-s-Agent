import { Sparkle } from '@phosphor-icons/react'
import { memo, useMemo, type ReactNode } from 'react'
import type { Components } from 'react-markdown'
import type { LiveStreamState, LiveThinkingSegment } from '../../stores/app-state'
import { useAppStore } from '../../stores/appStore'
import { ExecutionTimeline, type TimelineToolEntry } from './ExecutionTimeline'
import { StreamingMarkdown } from './StreamingMarkdown'

const LiveTimeline = memo(ExecutionTimeline)

type ChronologicalLiveGroup =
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

export function AssistantResponse({ children, active = false }: { children: ReactNode; active?: boolean }) {
  return (
    <article className="assistant-response" data-active={active}>
      <header className="assistant-response-heading">
        <span className="assistant-response-icon"><Sparkle size={15} weight="fill" aria-hidden="true" /></span>
        <span>助手</span>
        {active && (
          <span className="ea-call-pill" role="status">
            <span className="ea-call-beacon" aria-hidden="true">
              <span className="ea-call-beacon-core" />
            </span>
            <span className="ea-call-wave" aria-hidden="true">
              <i /><i /><i />
            </span>
            <span>处理中</span>
          </span>
        )}
      </header>
      {children}
    </article>
  )
}

export const LiveAssistantContent = memo(function LiveAssistantContent({
  stream,
  components,
  busy
}: {
  stream: LiveStreamState
  components: Components
  busy: boolean
}) {
  const groups = useMemo<ChronologicalLiveGroup[]>(() => {
    const segById = new Map(stream.thinkingSegments.map((s) => [s.id, s]))
    const toolById = new Map(stream.tools.map((t) => [t.toolCallId, t]))
    const ordered = stream.orderedItems ?? []

    if (ordered.length === 0) {
      return []
    }

    const result: ChronologicalLiveGroup[] = []
    let currentTimeline: Extract<ChronologicalLiveGroup, { type: 'timeline' }> | null = null

    const flushTimeline = (): void => {
      if (currentTimeline && (currentTimeline.thinkingSegments.length > 0 || currentTimeline.tools.length > 0)) {
        result.push(currentTimeline)
      }
      currentTimeline = null
    }

    for (let i = 0; i < ordered.length; i++) {
      const item = ordered[i]
      if (item.type === 'text') {
        if (!item.text.trim() && result.length === 0 && !currentTimeline) continue
        flushTimeline()
        if (item.text) {
          result.push({ type: 'text', key: item.id, text: item.text })
        }
      } else if (item.type === 'thinking') {
        const seg = segById.get(item.segmentId)
        if (!seg || !seg.text.trim()) continue
        if (!currentTimeline) {
          currentTimeline = {
            type: 'timeline',
            key: `tl_${item.segmentId}_${i}`,
            thinkingSegments: [],
            tools: []
          }
        }
        currentTimeline.thinkingSegments.push({
          ...seg,
          afterToolCount: currentTimeline.tools.length
        })
      } else if (item.type === 'tool') {
        const tool = toolById.get(item.toolCallId)
        if (!tool) continue
        if (!currentTimeline) {
          currentTimeline = {
            type: 'timeline',
            key: `tl_${item.toolCallId}_${i}`,
            thinkingSegments: [],
            tools: []
          }
        }
        currentTimeline.tools.push({
          id: tool.toolCallId,
          name: tool.name,
          input: tool.input,
          status: tool.status,
          output: tool.output,
          durationMs: tool.durationMs
        })
      }
    }
    flushTimeline()
    return result
  }, [stream])

  return (
    <AssistantResponse active={busy}>
      {groups.length === 0 ? (
        <div className="space-y-2.5">
          {busy && stream.firstTokenAt === undefined && (
            <div className="ea-call-waiting-card" role="status">
              <span className="ea-call-beacon" aria-hidden="true">
                <span className="ea-call-beacon-core" />
              </span>
              <span className="ea-call-wave" aria-hidden="true">
                <i /><i /><i />
              </span>
              <span>正在接通模型响应...</span>
            </div>
          )}
          <LiveTimeline
            thinking=""
            thinkingSegments={[]}
            tools={[]}
            streaming={busy}
            waitingFirstToken={busy && stream.firstTokenAt === undefined}
            startedAt={stream.startedAt}
            ttftMs={stream.ttftMs}
            hasAnswerText={false}
            defaultOpen={false}
          />
        </div>
      ) : (
        groups.map((group, idx) => {
          const isLast = idx === groups.length - 1
          if (group.type === 'text') {
            return (
              <StreamingMarkdown
                key={group.key}
                text={group.text}
                components={components}
                streaming={busy && isLast}
              />
            )
          }
          return (
            <LiveTimeline
              key={group.key}
              thinkingSegments={group.thinkingSegments}
              tools={group.tools}
              streaming={busy && isLast}
              waitingFirstToken={false}
              startedAt={idx === 0 ? stream.startedAt : undefined}
              ttftMs={idx === 0 ? stream.ttftMs : undefined}
              hasAnswerText={!isLast}
              defaultOpen={false}
            />
          )
        })
      )}
    </AssistantResponse>
  )
})

export const LiveAssistantResponse = memo(function LiveAssistantResponse(
  { components, busy }: { components: Components; busy: boolean }
) {
  const stream = useAppStore((state) => state.liveStream)
  if (!stream) return null
  return <LiveAssistantContent stream={stream} components={components} busy={busy} />
})
