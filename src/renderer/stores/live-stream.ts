import type { LiveOrderedItem, LiveStreamState } from './app-state'

export function createInitialLiveStream(turnId: string, now = Date.now()): LiveStreamState {
  return {
    turnId,
    startedAt: now,
    thinking: '',
    thinkingSegments: [],
    text: '',
    tools: [],
    orderedItems: []
  }
}

export function applyDeltaToLiveStream(
  prev: LiveStreamState | null | undefined,
  turnId: string,
  thinkingDelta: string,
  textDelta: string,
  now = Date.now()
): LiveStreamState {
  const base: LiveStreamState =
    prev && (prev.turnId === turnId || prev.turnId === 'pending')
      ? { ...prev, turnId, orderedItems: prev.orderedItems ?? [] }
      : createInitialLiveStream(turnId, now)

  const hasContent = Boolean(thinkingDelta || textDelta)
  const firstTokenAt = base.firstTokenAt ?? (hasContent ? now : undefined)
  const ttftMs =
    base.ttftMs ?? (firstTokenAt !== undefined ? Math.max(0, firstTokenAt - base.startedAt) : undefined)

  let nextSegments = base.thinkingSegments
  let nextOrdered: LiveOrderedItem[] = base.orderedItems

  if (thinkingDelta) {
    const toolCount = base.tools.length
    const lastSeg = nextSegments[nextSegments.length - 1]
    const lastOrdered = nextOrdered[nextOrdered.length - 1]
    if (
      lastSeg &&
      lastSeg.afterToolCount === toolCount &&
      !lastSeg.endedAt &&
      lastOrdered?.type === 'thinking' &&
      lastOrdered.segmentId === lastSeg.id
    ) {
      nextSegments = [
        ...nextSegments.slice(0, -1),
        { ...lastSeg, text: lastSeg.text + thinkingDelta }
      ]
    } else {
      const segId = `think_${nextSegments.length}_${now}`
      nextSegments = [
        ...nextSegments,
        {
          id: segId,
          text: thinkingDelta,
          startedAt: now,
          afterToolCount: toolCount
        }
      ]
      nextOrdered = [...nextOrdered, { type: 'thinking', segmentId: segId }]
    }
  }

  if (textDelta) {
    if (nextSegments.length > 0) {
      const lastSeg = nextSegments[nextSegments.length - 1]
      if (!lastSeg.endedAt) {
        nextSegments = [
          ...nextSegments.slice(0, -1),
          { ...lastSeg, endedAt: now }
        ]
      }
    }
    const lastOrdered = nextOrdered[nextOrdered.length - 1]
    if (lastOrdered && lastOrdered.type === 'text') {
      nextOrdered = [
        ...nextOrdered.slice(0, -1),
        { ...lastOrdered, text: lastOrdered.text + textDelta }
      ]
    } else {
      nextOrdered = [
        ...nextOrdered,
        { type: 'text', id: `text_${nextOrdered.length}_${now}`, text: textDelta }
      ]
    }
  }

  return {
    ...base,
    firstTokenAt,
    ttftMs,
    thinking: thinkingDelta ? base.thinking + thinkingDelta : base.thinking,
    thinkingSegments: nextSegments,
    text: textDelta ? base.text + textDelta : base.text,
    orderedItems: nextOrdered
  }
}
