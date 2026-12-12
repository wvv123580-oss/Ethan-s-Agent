import fs from 'node:fs'
import crypto from 'node:crypto'
import type { SendMessagePayload } from '../../shared/ipc-channels'
import type { SubmissionRecord } from '../../shared/types/workflow'
import { atomicWriteFileSync } from '../storage/atomic-file'

export function submissionSignature(p: SendMessagePayload) {
  return crypto
    .createHash('sha256')
    .update(
      JSON.stringify([
        p.sessionId,
        p.command ?? '',
        p.text,
        p.attachments?.files ?? [],
        p.attachments?.images ?? [],
        p.confirmedSkills ?? p.attachments?.skills ?? []
      ])
    )
    .digest('hex')
}

/** A durable stage boundary: interrupted commands are never automatically replayed. */
export class SubmissionJournal {
  private records: SubmissionRecord[] = []
  private recoveryRestricted = false
  private restrictionReason = ''

  constructor(private file: string) {
    if (fs.existsSync(file)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
        if (!Array.isArray(parsed)) {
          throw new Error('Invalid submissions journal format')
        }
        this.records = parsed as SubmissionRecord[]
        for (const record of this.records) {
          if (record.stage === 'command_running' || record.stage === 'message_running') {
            record.stage = 'uncertain'
          }
        }
      } catch {
        // Isolate corrupt journal so app still boots, while explicitly flagging restricted replay state
        const quarantinePath = `${file}.invalid.${Date.now()}`
        try {
          fs.renameSync(file, quarantinePath)
        } catch {
          // ignore quarantine rename error
        }
        this.records = []
        this.recoveryRestricted = true
        this.restrictionReason = '发送日志损坏已安全隔离，历史防重放记录已进入受限状态；重发敏感指令前请先核对对话历史。'
      }
    }
  }

  isRecoveryRestricted(): boolean {
    return this.recoveryRestricted
  }

  getRestrictionReason(): string {
    return this.restrictionReason
  }

  acknowledgeRestriction(): void {
    this.recoveryRestricted = false
    this.restrictionReason = ''
  }

  purgeSession(sessionId: string): void {
    const next = this.records.filter((r) => r.payload.sessionId !== sessionId)
    if (next.length === this.records.length) return
    try {
      atomicWriteFileSync(this.file, JSON.stringify(next))
      this.records = next
    } catch {
      // non-fatal during cleanup
    }
  }

  get(id: string) {
    return this.records.find((r) => r.id === id)
  }

  pending(payload: SendMessagePayload) {
    return this.records.find(
      (r) =>
        r.stage !== 'completed' &&
        r.stage !== 'dismissed' &&
        r.payload.sessionId === payload.sessionId &&
        (r.signature ?? submissionSignature(r.payload)) === submissionSignature(payload)
    )
  }

  list(sessionId: string) {
    return this.records
      .filter((r) => r.payload.sessionId === sessionId)
      .map((r) => ({ ...r, payload: { ...r.payload, attachments: undefined } }))
  }

  save(record: SubmissionRecord) {
    let records = this.records.filter((r) => r.id !== record.id)
    records.push(
      structuredClone({ ...record, signature: record.signature ?? submissionSignature(record.payload) })
    )
    // Completed batches need only their receipt; unfinished attachment data stays recoverable.
    records = records.map((r) =>
      r.stage === 'completed' || r.stage === 'dismissed'
        ? { ...r, payload: { ...r.payload, attachments: undefined } }
        : r
    )
    if (records.length > 100) {
      const unfinished = records.filter((r) => r.stage !== 'completed' && r.stage !== 'dismissed')
      if (unfinished.length > 50) {
        throw new Error('未完成发送批次过多，请先处理历史中断')
      }
      records = [
        ...records.filter((r) => r.stage === 'completed' || r.stage === 'dismissed').slice(-50),
        ...unfinished
      ]
    }
    const body = JSON.stringify(records)
    if (Buffer.byteLength(body) > 64 * 1024 * 1024) {
      throw new Error('待恢复发送附件超过 64MB，请先处理历史中断')
    }
    atomicWriteFileSync(this.file, body)
    this.records = records
  }
}
