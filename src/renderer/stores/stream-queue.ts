import type { AgentStreamEvent } from '../../shared/types/agent'
import type { AppStoreState } from './app-state'
import { applyDeltaToLiveStream } from './live-stream'

interface PendingDeltaChunk {
  turnId: string
  thinking: string
  text: string
}

type StreamState = Pick<AppStoreState, 'activeSession' | 'liveStream' | 'liveStreamsBySession'>
type StreamDelta = Extract<AgentStreamEvent, { type: 'thinking_delta' | 'text_delta' }>

export function createStreamQueue(update: (reduce: (state: StreamState) => Partial<StreamState>) => void) {
  const pending = new Map<string, PendingDeltaChunk>()
  let frameScheduled = false
  const flushPendingDeltas = (onlySessionId?: string): void => {
    const chunk = onlySessionId === undefined ? undefined : pending.get(onlySessionId)
    const entries = onlySessionId === undefined ? [...pending] : chunk ? [[onlySessionId, chunk] as const] : []
    if (onlySessionId === undefined) pending.clear()
    else pending.delete(onlySessionId)

    if (entries.length === 0) return
    const now = Date.now()
    update((s) => {
      const nextStreams = { ...s.liveStreamsBySession }
      let activeLive = s.liveStream
      const activeId = s.activeSession?.id
      for (const [sid, chunk] of entries) {
        const updated = applyDeltaToLiveStream(
          nextStreams[sid],
          chunk.turnId,
          chunk.thinking,
          chunk.text,
          now
        )
        nextStreams[sid] = updated
        if (sid === activeId) {
          activeLive = updated
        }
      }
      return {
        liveStreamsBySession: nextStreams,
        liveStream: activeLive
      }
    })
  }

  const scheduleDeltaFlush = (): void => {
    if (frameScheduled) return
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      frameScheduled = true
      let flushed = false
      let frameId = 0
      const flush = (): void => {
        if (flushed) return
        flushed = true
        clearTimeout(fallback)
        window.cancelAnimationFrame?.(frameId)
        frameScheduled = false
        flushPendingDeltas()
      }
      // Chromium may suspend animation frames when covered/minimized. Keep stream state current.
      const fallback = setTimeout(flush, 50)
      frameId = window.requestAnimationFrame(flush)
    } else {
      flushPendingDeltas()
    }
  }

  return {
    flush: flushPendingDeltas,
    discard(sessionId: string): void {
      pending.delete(sessionId)
    },
    enqueue(event: StreamDelta): void {
      let chunk = pending.get(event.sessionId)
      if (chunk?.turnId !== event.turnId) {
        if (chunk) flushPendingDeltas(event.sessionId)
        chunk = { turnId: event.turnId, thinking: '', text: '' }
        pending.set(event.sessionId, chunk)
      }
      if (event.type === 'thinking_delta') chunk.thinking += event.delta
      else chunk.text += event.delta
      scheduleDeltaFlush()
    }
  }
}
