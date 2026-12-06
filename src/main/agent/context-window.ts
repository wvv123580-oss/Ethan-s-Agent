import fs from 'node:fs'
import path from 'node:path'
import type { ContentBlock, NormalizedMessage } from '../../shared/types/provider'

export const DEFAULT_TOOL_OUTPUT_MAX_CHARS = 10_000
export const DEFAULT_MASK_THRESHOLD_CHARS = 1_200
export const DEFAULT_KEEP_RECENT_TOOL_STEPS = 3

/**
 * Head + Tail smart truncation for a single oversized tool output.
 * Preserves top structural context (35%) and bottom error/summary tail (55%).
 */
export function truncateToolOutput(
  output: string,
  maxChars = DEFAULT_TOOL_OUTPUT_MAX_CHARS
): string {
  if (!output || output.length <= maxChars) return output
  const headChars = Math.floor(maxChars * 0.35)
  const tailChars = Math.floor(maxChars * 0.55)
  const omittedChars = output.length - headChars - tailChars
  const totalLines = output.split(/\r?\n/).length
  const head = output.slice(0, headChars).trimEnd()
  const tail = output.slice(output.length - tailChars).trimStart()
  return `${head}\n\n... [已智能省略中间 ${omittedChars} 字符（全文共 ${totalLines} 行）；如需查看细节请按行号读取或用关键词检索] ...\n\n${tail}`
}

/**
 * Spills oversized tool output to a local archive file and returns a compact indexed preview
 * (head 35% + tail 55% + file path + line count) so no information is permanently lost.
 */
export function spillOversizedToolOutput(
  output: string,
  archiveDir: string,
  toolCallId: string,
  maxChars = DEFAULT_TOOL_OUTPUT_MAX_CHARS
): string {
  if (!output || output.length <= maxChars) return output
  const totalLines = output.split(/\r?\n/).length
  const headChars = Math.floor(maxChars * 0.35)
  const tailChars = Math.floor(maxChars * 0.55)
  const omittedChars = output.length - headChars - tailChars
  const head = output.slice(0, headChars).trimEnd()
  const tail = output.slice(output.length - tailChars).trimStart()

  let savedPath = ''
  try {
    fs.mkdirSync(archiveDir, { recursive: true })
    const safeId = toolCallId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48) || 'output'
    savedPath = path.join(archiveDir, `${safeId}.log`)
    fs.writeFileSync(savedPath, output, 'utf8')
  } catch {
    savedPath = ''
  }

  const pointer = savedPath
    ? `完整输出已归档至 \`${savedPath}\`（共 ${totalLines} 行，省略中间 ${omittedChars} 字符），需要细节时可用 read_file 按行号精读`
    : `已智能省略中间 ${omittedChars} 字符（全文共 ${totalLines} 行）`
  return `${head}\n\n... [${pointer}] ...\n\n${tail}`
}

/**
 * Sliding-window Observation Masking:
 * Returns a fresh shallow-cloned message array for model inference WITHOUT mutating stored messages.
 * Keeps the most recent `keepRecentToolSteps` tool-result messages verbatim, and masks older large
 * successful tool outputs into compact metadata placeholders so attention stays sharp.
 */
export function projectMessagesForModel(
  messages: NormalizedMessage[],
  options?: {
    keepRecentToolSteps?: number
    maskThresholdChars?: number
    maxSingleToolOutputChars?: number
  }
): NormalizedMessage[] {
  const keepRecent = options?.keepRecentToolSteps ?? DEFAULT_KEEP_RECENT_TOOL_STEPS
  const maskThreshold = options?.maskThresholdChars ?? DEFAULT_MASK_THRESHOLD_CHARS
  const maxSingle = options?.maxSingleToolOutputChars ?? DEFAULT_TOOL_OUTPUT_MAX_CHARS

  // Collect indices of messages that contain tool_result blocks
  const toolResultMsgIndices: number[] = []
  for (let i = 0; i < messages.length; i++) {
    if (messages[i].blocks.some((b) => b.type === 'tool_result')) {
      toolResultMsgIndices.push(i)
    }
  }

  const protectedSet = new Set<number>(toolResultMsgIndices.slice(-keepRecent))

  return messages.map((msg, idx) => {
    const hasToolResult = msg.blocks.some((b) => b.type === 'tool_result')
    if (!hasToolResult) return msg

    const isProtected = protectedSet.has(idx)
    let changed = false
    const nextBlocks: ContentBlock[] = msg.blocks.map((block) => {
      if (block.type !== 'tool_result') return block
      const tr = block

      // Always apply single-output smart head+tail cap even for recent steps
      if (isProtected) {
        if (tr.output.length > maxSingle) {
          changed = true
          return { ...tr, output: truncateToolOutput(tr.output, maxSingle) }
        }
        return block
      }

      // Older step: mask oversized successful tool outputs (keep short outputs & concise errors)
      if (!tr.isError && tr.output.length > maskThreshold) {
        changed = true
        const lineCount = tr.output.split(/\r?\n/).length
        const preview = tr.output.slice(0, 160).replace(/\s+/g, ' ').trim()
        return {
          ...tr,
          output: `[已归档历史输出: ${tr.name} · 共 ${tr.output.length} 字符 / ${lineCount} 行 · 开头预览: "${preview}…" · 如需核对细节请重新调用工具]`
        }
      }

      if (tr.output.length > maxSingle) {
        changed = true
        return { ...tr, output: truncateToolOutput(tr.output, maxSingle) }
      }

      return block
    })

    return changed ? { ...msg, blocks: nextBlocks } : msg
  })
}

/**
 * Finds a safe split index for conversation compaction so we NEVER split between
 * an assistant message containing `tool_call` blocks and its immediately following
 * user message containing paired `tool_result` blocks.
 */
export function findSafeSplitIndex(messages: NormalizedMessage[], keepCount: number): number {
  if (messages.length <= keepCount + 1) return 0
  let splitIdx = Math.max(1, messages.length - keepCount)

  // If the first message of `recent` is a tool_result message, step backwards so its
  // paired assistant(tool_call) stays together in `recent`.
  while (
    splitIdx > 1 &&
    messages[splitIdx]?.role === 'user' &&
    messages[splitIdx].blocks.some((b) => b.type === 'tool_result')
  ) {
    splitIdx -= 1
  }

  // Also ensure the last message of `older` is not an assistant message with dangling tool_calls
  while (
    splitIdx > 1 &&
    messages[splitIdx - 1]?.role === 'assistant' &&
    messages[splitIdx - 1].blocks.some((b) => b.type === 'tool_call')
  ) {
    splitIdx -= 1
  }

  return splitIdx
}

function stableStringify(val: unknown): string {
  if (val === null || typeof val !== 'object') return JSON.stringify(val)
  if (Array.isArray(val)) return `[${val.map(stableStringify).join(',')}]`
  const obj = val as Record<string, unknown>
  const keys = Object.keys(obj).sort()
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`
}

/**
 * Tracks repeated failing tool calls within a turn to break doom loops early.
 */
export class DoomLoopGuard {
  private signatureFailures = new Map<string, number>()
  private editFileFailures = new Map<string, number>()

  record(name: string, input: Record<string, unknown>, isError: boolean): string | null {
    const sig = `${name}::${stableStringify(input)}`
    const targetPath = typeof input.path === 'string' ? input.path : ''

    if (!isError) {
      this.signatureFailures.delete(sig)
      if (name === 'edit_file' && targetPath) {
        this.editFileFailures.delete(targetPath)
      }
      return null
    }

    const sigCount = (this.signatureFailures.get(sig) ?? 0) + 1
    this.signatureFailures.set(sig, sigCount)

    if (name === 'edit_file' && targetPath) {
      const editCount = (this.editFileFailures.get(targetPath) ?? 0) + 1
      this.editFileFailures.set(targetPath, editCount)
      if (editCount >= 3) {
        return `[系统自检提醒] 你已连续 ${editCount} 次修改 "${targetPath}" 失败。请停止盲目重试：先调用 read_file 重新读取该文件最新内容，核对精确文本与缩进后再修改。`
      }
    }

    if (sigCount >= 2) {
      return `[系统自检提醒] 你已连续 ${sigCount} 次以完全相同的参数调用 "${name}" 并失败。请更换排查思路、修正参数，或向用户说明当前阻塞点。`
    }

    return null
  }
}

/**
 * Determines whether an API/network error is transient and safe to retry with exponential backoff.
 */
export function isRetryableTransientError(err: unknown): boolean {
  if (!err) return false
  const msg = err instanceof Error ? err.message : String(err)
  const lower = msg.toLowerCase()
  if (lower.includes('abort') || lower.includes('cancel')) return false
  const status = (err as { status?: number; statusCode?: number })?.status ??
    (err as { statusCode?: number })?.statusCode
  if (status && [408, 429, 500, 502, 503, 504, 529].includes(status)) return true
  return (
    /\b(429|500|502|503|504|529)\b/.test(msg) ||
    lower.includes('rate limit') ||
    lower.includes('overloaded') ||
    lower.includes('too many requests') ||
    lower.includes('econnreset') ||
    lower.includes('etimedout') ||
    lower.includes('socket hang up') ||
    lower.includes('fetch failed') ||
    lower.includes('network error')
  )
}
