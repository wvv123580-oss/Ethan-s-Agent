import fs from 'node:fs'
import path from 'node:path'
import { atomicWriteFileSync } from '../storage/atomic-file'
import type { PromptPrefixMetrics } from './context-assembler'

export interface TurnTelemetrySnapshot {
  turnId: string
  sessionId: string
  at: number
  durationMs: number
  compacted: boolean
  prefix: PromptPrefixMetrics
  toolCallCount: number
  toolFailureCount: number
  maxConsecutiveFailures: number
  repeatedSameCallCount: number
  suspectedLoop: boolean
}

/**
 * Tracks per-turn tool failure & repetition patterns to detect "agent spinning in place" early.
 */
export class TurnLoopTracker {
  private callCounts = new Map<string, number>()
  private lastSig = ''
  private consecutiveSameSig = 0
  totalCalls = 0
  totalFailures = 0
  consecutiveFailures = 0
  maxConsecutiveFailures = 0
  maxSameCallRepeats = 0

  record(toolName: string, input: Record<string, unknown>, isError: boolean): {
    suspectedLoop: boolean
    reason?: string
  } {
    this.totalCalls++
    const sig = `${toolName}::${JSON.stringify(input ?? {})}`
    const nextCount = (this.callCounts.get(sig) ?? 0) + 1
    this.callCounts.set(sig, nextCount)
    if (sig === this.lastSig) {
      this.consecutiveSameSig++
    } else {
      this.lastSig = sig
      this.consecutiveSameSig = 1
    }
    if (nextCount > this.maxSameCallRepeats) this.maxSameCallRepeats = nextCount

    if (isError) {
      this.totalFailures++
      this.consecutiveFailures++
      if (this.consecutiveFailures > this.maxConsecutiveFailures) {
        this.maxConsecutiveFailures = this.consecutiveFailures
      }
    } else {
      this.consecutiveFailures = 0
    }

    if (this.consecutiveSameSig >= 3) {
      return { suspectedLoop: true, reason: `工具 ${toolName} 以相同参数连续调用 ${this.consecutiveSameSig} 次` }
    }
    if (nextCount >= 4) {
      return { suspectedLoop: true, reason: `工具 ${toolName} 本轮以相同参数累计重复调用 ${nextCount} 次` }
    }
    if (this.consecutiveFailures >= 4) {
      return { suspectedLoop: true, reason: `连续 ${this.consecutiveFailures} 次工具调用失败` }
    }
    if (this.totalCalls >= 20) {
      return { suspectedLoop: true, reason: `单轮工具调用已达 ${this.totalCalls} 次` }
    }
    return { suspectedLoop: false }
  }
}

/**
 * Lightweight, privacy-safe structural turn snapshot recorder (default-on, bounded to 30 turns/session).
 */
export class TurnTelemetryStore {
  private readonly dir: string

  constructor(dataDir: string) {
    this.dir = path.join(dataDir, 'turn-telemetry')
  }

  record(snapshot: TurnTelemetrySnapshot): void {
    try {
      const safeId = snapshot.sessionId.replace(/[^a-zA-Z0-9_-]/g, '_')
      const file = path.join(this.dir, `${safeId}.json`)
      const existing = this.list(snapshot.sessionId)
      const next = [...existing.filter((x) => x.turnId !== snapshot.turnId), snapshot].slice(-30)
      atomicWriteFileSync(file, JSON.stringify(next))
    } catch {
      // Non-fatal telemetry failure
    }
  }

  list(sessionId: string): TurnTelemetrySnapshot[] {
    try {
      const safeId = sessionId.replace(/[^a-zA-Z0-9_-]/g, '_')
      const file = path.join(this.dir, `${safeId}.json`)
      if (!fs.existsSync(file)) return []
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
      return Array.isArray(parsed) ? (parsed as TurnTelemetrySnapshot[]) : []
    } catch {
      return []
    }
  }

  purgeSession(sessionId: string): void {
    try {
      const safeId = sessionId.replace(/[^a-zA-Z0-9_-]/g, '_')
      const file = path.join(this.dir, `${safeId}.json`)
      if (fs.existsSync(file)) fs.unlinkSync(file)
    } catch {
      // non-fatal
    }
  }
}
