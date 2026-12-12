import crypto from 'node:crypto'
import type { ContentBlock, NormalizedMessage } from '../../shared/types/provider'
import type { ToolDefinition } from '../../shared/types/tool'
import { applyContextCheckpoint, type ContextCheckpoint } from './compactor'
import { DEFAULT_TOOL_OUTPUT_MAX_CHARS, truncateToolOutput } from './context-window'

export interface PromptPrefixMetrics {
  systemPrefixHash: string
  prefixChars: number
  ephemeralTailChars: number
  messageCount: number
  commonPrefixChars: number
  prefixHitRatio: number
}

export interface AssembledModelContext {
  systemPrompt: string
  messages: NormalizedMessage[]
  tools: ToolDefinition[]
  /** Deterministic serialization of the immutable prefix (system + tools + persisted history) for cache tracking. */
  canonicalPrefix: string
  metrics: PromptPrefixMetrics
}

function canonicalizeValue(val: unknown): unknown {
  if (val === null || typeof val !== 'object') return val
  if (Array.isArray(val)) return val.map(canonicalizeValue)
  const sorted: Record<string, unknown> = {}
  for (const key of Object.keys(val as Record<string, unknown>).sort()) {
    const v = (val as Record<string, unknown>)[key]
    if (v !== undefined) sorted[key] = canonicalizeValue(v)
  }
  return sorted
}

/**
 * Returns a deterministic, alphabetically sorted tool list with canonicalized JSON schema key ordering
 * so provider prompt prefix caches never invalidate due to registration order drift.
 */
export function canonicalizeTools(tools: ToolDefinition[]): ToolDefinition[] {
  return [...tools]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((t) => canonicalizeValue(t) as ToolDefinition)
}

export function computeCommonPrefixLength(a: string, b: string): number {
  const len = Math.min(a.length, b.length)
  let i = 0
  while (i < len && a.charCodeAt(i) === b.charCodeAt(i)) i++
  return i
}

/**
 * Pure, Electron-free ContextAssembler enforcing Prompt Prefix Cache discipline:
 * 1. Static `systemPrompt` prefix + canonicalized `tools` remain byte-identical across turns.
 * 2. Persisted history uses Generational Freeze (checkpoint boundary only) — never mutating
 *    historical tool_result entries on a sliding window between turns.
 * 3. Volatile per-turn state (taskPlan, workflow checkpoint, invoked skills) is appended as an
 *    ephemeral tail that is sent to the model but NEVER written into persisted history.
 */
export function assembleModelContext(params: {
  sessionId: string
  staticSystemPrompt: string
  dynamicTailSections: string[]
  messages: NormalizedMessage[]
  checkpoint?: ContextCheckpoint
  tools: ToolDefinition[]
  maxSingleToolOutputChars?: number
  previousCanonicalPrefix?: string
  /** Keep thinking blocks only in the most recent N turns to prevent context bloat & attention dilution (default: 2). */
  keepRecentThinkingTurns?: number
}): AssembledModelContext {
  const maxSingle = params.maxSingleToolOutputChars ?? DEFAULT_TOOL_OUTPUT_MAX_CHARS
  const keepThinkingTurns = params.keepRecentThinkingTurns ?? 2
  const stableTools = canonicalizeTools(params.tools)
  const projectedHistory = applyContextCheckpoint(params.messages, params.checkpoint)

  // Identify the most recent N distinct turnIds so older thinking blocks can be safely pruned from model input
  const recentTurnIds = new Set<string>()
  for (let i = projectedHistory.length - 1; i >= 0 && recentTurnIds.size < keepThinkingTurns; i--) {
    const tid = projectedHistory[i].turnId
    if (tid) recentTurnIds.add(tid)
  }

  // Generational freeze: enforce deterministic single-output cap & prune stale thinking blocks (> N turns old)
  const frozenHistory: NormalizedMessage[] = projectedHistory.map((msg) => {
    const pruneThinking = msg.role === 'assistant' && !recentTurnIds.has(msg.turnId)
    const hasOversizedTool = msg.blocks.some((b) => b.type === 'tool_result' && b.output.length > maxSingle)
    const hasPrunableThinking = pruneThinking && msg.blocks.some((b) => b.type === 'thinking')
    if (!hasOversizedTool && !hasPrunableThinking) {
      return msg
    }
    const nextBlocks: ContentBlock[] = []
    for (const block of msg.blocks) {
      if (pruneThinking && block.type === 'thinking') continue
      if (block.type === 'tool_result' && block.output.length > maxSingle) {
        nextBlocks.push({ ...block, output: truncateToolOutput(block.output, maxSingle) })
      } else {
        nextBlocks.push(block)
      }
    }
    // Preserve at least a lightweight placeholder if an assistant turn only had thinking
    if (nextBlocks.length === 0) {
      return msg
    }
    return { ...msg, blocks: nextBlocks }
  })

  const systemPlusTools = `${params.staticSystemPrompt}\n\n__TOOLS__:${JSON.stringify(stableTools)}`
  const systemPrefixHash = crypto.createHash('sha256').update(systemPlusTools).digest('hex').slice(0, 16)
  const canonicalPrefix = `${systemPlusTools}\n\n__HISTORY__:${JSON.stringify(
    frozenHistory.map((m) => ({ r: m.role, b: m.blocks }))
  )}`

  const prev = params.previousCanonicalPrefix ?? ''
  const commonPrefixChars = prev ? computeCommonPrefixLength(prev, canonicalPrefix) : 0
  const prefixHitRatio =
    prev.length > 0 && canonicalPrefix.length > 0
      ? Number((commonPrefixChars / Math.max(1, prev.length)).toFixed(4))
      : 0

  const ephemeralTail = params.dynamicTailSections
    .map((s) => s.trim())
    .filter(Boolean)
    .join('\n\n')

  let finalMessages = frozenHistory
  if (ephemeralTail) {
    const tailBlock: ContentBlock = {
      type: 'text',
      text: `<ephemeral_turn_context>\n${ephemeralTail}\n</ephemeral_turn_context>`
    }
    const last = frozenHistory[frozenHistory.length - 1]
    if (last && last.role === 'user') {
      finalMessages = [
        ...frozenHistory.slice(0, -1),
        { ...last, blocks: [...last.blocks, tailBlock] }
      ]
    } else {
      finalMessages = [
        ...frozenHistory,
        {
          id: `ephemeral_tail_${frozenHistory.length}`,
          sessionId: params.sessionId,
          turnId: 'ephemeral',
          role: 'user',
          blocks: [tailBlock],
          createdAt: 0
        }
      ]
    }
  }

  return {
    systemPrompt: params.staticSystemPrompt,
    messages: finalMessages,
    tools: stableTools,
    canonicalPrefix,
    metrics: {
      systemPrefixHash,
      prefixChars: canonicalPrefix.length,
      ephemeralTailChars: ephemeralTail.length,
      messageCount: finalMessages.length,
      commonPrefixChars,
      prefixHitRatio
    }
  }
}
