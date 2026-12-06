import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { createTwoFilesPatch } from 'diff'
import type { FileChangeRecord } from '../../shared/types/agent'
import type { FileSnapshot } from '../../shared/types/workspace'
import type { AppStore } from '../storage/store'

const BASELINE_IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'out',
  'build',
  '.next',
  '.nuxt',
  '.venv',
  'venv',
  '__pycache__',
  'target',
  '.turbo',
  '.cache',
  'coverage'
])

const BINARY_EXTS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.bmp', '.svgz',
  '.pdf', '.zip', '.tar', '.gz', '.7z', '.rar', '.exe', '.dll', '.so',
  '.dylib', '.bin', '.wasm', '.woff', '.woff2', '.ttf', '.eot', '.otf',
  '.mp3', '.mp4', '.mov', '.avi', '.mkv', '.wav', '.ogg', '.db', '.sqlite',
  '.sqlite3', '.asar', '.node', '.tsbuildinfo'
])

const MAX_FILE_BYTES = 200 * 1024
const MAX_TOTAL_BYTES = 12 * 1024 * 1024
const MAX_FILES = 1200
const MAX_DEPTH = 7

export interface WorkspaceFileEntrySnapshot {
  mtimeMs: number
  size: number
  content: string
}

export type WorkspaceBaseline = Map<string, WorkspaceFileEntrySnapshot>

function isProbablyBinaryBuffer(buf: Buffer): boolean {
  const len = Math.min(buf.length, 2048)
  for (let i = 0; i < len; i++) {
    if (buf[i] === 0) return true
  }
  return false
}

export function captureWorkspaceBaseline(workspaceRoot: string | null): WorkspaceBaseline | null {
  if (!workspaceRoot || !fs.existsSync(workspaceRoot)) return null
  const root = path.resolve(workspaceRoot)
  const baseline: WorkspaceBaseline = new Map()
  let totalBytes = 0

  const walk = (dir: string, depth: number): void => {
    if (depth > MAX_DEPTH || baseline.size >= MAX_FILES || totalBytes >= MAX_TOTAL_BYTES) return
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      if (baseline.size >= MAX_FILES || totalBytes >= MAX_TOTAL_BYTES) return
      if (entry.isSymbolicLink()) continue
      if (entry.isDirectory()) {
        if (BASELINE_IGNORED_DIRS.has(entry.name)) continue
        walk(path.join(dir, entry.name), depth + 1)
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase()
        if (BINARY_EXTS.has(ext)) continue
        const fullPath = path.join(dir, entry.name)
        try {
          const stat = fs.statSync(fullPath)
          if (stat.size > MAX_FILE_BYTES || totalBytes + stat.size > MAX_TOTAL_BYTES) continue
          const buf = fs.readFileSync(fullPath)
          if (isProbablyBinaryBuffer(buf)) continue
          totalBytes += buf.length
          baseline.set(fullPath, {
            mtimeMs: stat.mtimeMs,
            size: stat.size,
            content: buf.toString('utf8')
          })
        } catch {
          // skip unreadable file
        }
      }
    }
  }

  walk(root, 0)
  return baseline
}

function countDiffLines(diff: string): { additions: number; deletions: number } {
  let additions = 0
  let deletions = 0
  for (const line of diff.split('\n')) {
    if (line.startsWith('+++') || line.startsWith('---') || line.startsWith('@@')) continue
    if (line.startsWith('+')) additions++
    else if (line.startsWith('-')) deletions++
  }
  return { additions, deletions }
}

export class SnapshotManager {
  constructor(private store: AppStore) {}

  captureBeforeChange(params: {
    sessionId: string
    turnId: string
    filePath: string
    workspaceRoot: string | null
    newContent: string | null // null indicates delete
  }): FileChangeRecord {
    const absPath = path.resolve(params.filePath)
    const relativePath = params.workspaceRoot
      ? path.relative(params.workspaceRoot, absPath) || path.basename(absPath)
      : absPath

    const existedBefore = fs.existsSync(absPath)
    const previousContent = existedBefore ? fs.readFileSync(absPath, 'utf8') : null
    const operation: FileSnapshot['operation'] =
      params.newContent === null ? 'delete' : existedBefore ? 'edit' : 'create'

    const diff = createTwoFilesPatch(
      relativePath,
      relativePath,
      previousContent ?? '',
      params.newContent ?? '',
      'before',
      'after'
    )
    const { additions, deletions } = countDiffLines(diff)

    const snapshot: FileSnapshot = {
      id: `snap_${crypto.randomUUID().slice(0, 10)}`,
      sessionId: params.sessionId,
      turnId: params.turnId,
      filePath: absPath,
      relativePath,
      operation,
      existedBefore,
      previousContent,
      diff,
      additions,
      deletions,
      undone: false,
      createdAt: Date.now()
    }
    this.store.saveSnapshot(snapshot)

    return {
      snapshotId: snapshot.id,
      sessionId: snapshot.sessionId,
      turnId: snapshot.turnId,
      filePath: snapshot.filePath,
      relativePath: snapshot.relativePath,
      operation: snapshot.operation,
      diff: snapshot.diff,
      additions: snapshot.additions,
      deletions: snapshot.deletions,
      undone: false,
      createdAt: snapshot.createdAt
    }
  }

  recordExternalChange(params: {
    sessionId: string
    turnId: string
    filePath: string
    workspaceRoot: string | null
    previousContent: string | null // null indicates created
    newContent: string | null // null indicates deleted
  }): FileChangeRecord | null {
    if (params.previousContent === params.newContent) return null
    const absPath = path.resolve(params.filePath)
    const relativePath = params.workspaceRoot
      ? path.relative(params.workspaceRoot, absPath).replace(/\\/g, '/') || path.basename(absPath)
      : absPath

    const existedBefore = params.previousContent !== null
    const operation: FileSnapshot['operation'] =
      params.newContent === null ? 'delete' : existedBefore ? 'edit' : 'create'

    const diff = createTwoFilesPatch(
      relativePath,
      relativePath,
      params.previousContent ?? '',
      params.newContent ?? '',
      'before',
      'after'
    )
    const { additions, deletions } = countDiffLines(diff)
    if (additions === 0 && deletions === 0) return null

    const snapshot: FileSnapshot = {
      id: `snap_${crypto.randomUUID().slice(0, 10)}`,
      sessionId: params.sessionId,
      turnId: params.turnId,
      filePath: absPath,
      relativePath,
      operation,
      existedBefore,
      previousContent: params.previousContent,
      diff,
      additions,
      deletions,
      undone: false,
      createdAt: Date.now()
    }
    this.store.saveSnapshot(snapshot)

    return {
      snapshotId: snapshot.id,
      sessionId: snapshot.sessionId,
      turnId: snapshot.turnId,
      filePath: snapshot.filePath,
      relativePath: snapshot.relativePath,
      operation: snapshot.operation,
      diff: snapshot.diff,
      additions: snapshot.additions,
      deletions: snapshot.deletions,
      undone: false,
      createdAt: snapshot.createdAt
    }
  }

  diffWorkspaceAndRecord(params: {
    sessionId: string
    turnId: string
    workspaceRoot: string | null
    baseline: WorkspaceBaseline | null
    maxChanges?: number
  }): FileChangeRecord[] {
    if (!params.workspaceRoot || !params.baseline || !fs.existsSync(params.workspaceRoot)) {
      return []
    }
    const after = captureWorkspaceBaseline(params.workspaceRoot)
    if (!after) return []

    const maxChanges = params.maxChanges ?? 60
    const records: FileChangeRecord[] = []

    // 1. Created or modified files
    for (const [fullPath, afterEntry] of after.entries()) {
      if (records.length >= maxChanges) break
      const beforeEntry = params.baseline.get(fullPath)
      if (!beforeEntry) {
        const rec = this.recordExternalChange({
          sessionId: params.sessionId,
          turnId: params.turnId,
          filePath: fullPath,
          workspaceRoot: params.workspaceRoot,
          previousContent: null,
          newContent: afterEntry.content
        })
        if (rec) records.push(rec)
      } else if (
        (beforeEntry.mtimeMs !== afterEntry.mtimeMs || beforeEntry.size !== afterEntry.size) &&
        beforeEntry.content !== afterEntry.content
      ) {
        const rec = this.recordExternalChange({
          sessionId: params.sessionId,
          turnId: params.turnId,
          filePath: fullPath,
          workspaceRoot: params.workspaceRoot,
          previousContent: beforeEntry.content,
          newContent: afterEntry.content
        })
        if (rec) records.push(rec)
      }
    }

    // 2. Deleted files
    for (const [fullPath, beforeEntry] of params.baseline.entries()) {
      if (records.length >= maxChanges) break
      if (!after.has(fullPath) && !fs.existsSync(fullPath)) {
        const rec = this.recordExternalChange({
          sessionId: params.sessionId,
          turnId: params.turnId,
          filePath: fullPath,
          workspaceRoot: params.workspaceRoot,
          previousContent: beforeEntry.content,
          newContent: null
        })
        if (rec) records.push(rec)
      }
    }

    return records
  }

  undoSnapshot(snapshotId: string): { ok: boolean; message: string } {
    const snap = this.store.getSnapshot(snapshotId)
    if (!snap) return { ok: false, message: '未找到快照记录' }
    if (snap.undone) return { ok: false, message: '该快照已经撤回' }

    if (snap.existedBefore) {
      fs.mkdirSync(path.dirname(snap.filePath), { recursive: true })
      fs.writeFileSync(snap.filePath, snap.previousContent ?? '', 'utf8')
    } else if (fs.existsSync(snap.filePath)) {
      fs.unlinkSync(snap.filePath)
    }
    this.store.markSnapshotUndone(snapshotId)
    return { ok: true, message: `已撤回 ${snap.relativePath}` }
  }

  undoTurn(sessionId: string, turnId: string): { ok: boolean; count: number } {
    const snaps = this.store.listTurnSnapshots(sessionId, turnId)
    let count = 0
    for (const snap of snaps) {
      const res = this.undoSnapshot(snap.id)
      if (res.ok) count++
    }
    return { ok: true, count }
  }
}
