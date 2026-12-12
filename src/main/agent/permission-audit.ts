import fs from 'node:fs'
import path from 'node:path'

export interface PermissionAuditEntry {
  at: number
  sessionId: string
  toolName: string
  riskLevel: string
  summary: string
  decision: string
  source: 'policy' | 'user' | 'timeout' | 'abort'
}

const MAX_AUDIT_BYTES = 5 * 1024 * 1024 // 5 MB rotation threshold
const TAIL_READ_BYTES = 64 * 1024 // Read at most 64 KB tail when listing recent entries

const DANGEROUS_TOOL_RE =
  /(?:delete_file|rm\s+-rf|del\s+\/s|remove-item.*-recurse|git\s+push\s+.*--force|git\s+reset\s+--hard|npm\s+install|pnpm\s+(?:add|install)|pip\s+install|curl\s+.*\|\s*(?:sh|bash))/i

const SECRET_PATTERNS: Array<[RegExp, string]> = [
  [/\b(sk-[A-Za-z0-9_-]{12,})\b/g, 'sk-***REDACTED***'],
  [/\b(ghp_[A-Za-z0-9]{16,})\b/g, 'ghp_***REDACTED***'],
  [/\b(AIza[A-Za-z0-9_-]{20,})\b/g, 'AIza***REDACTED***'],
  [/(Bearer\s+)[A-Za-z0-9._~+/-]{10,}/gi, '$1***REDACTED***'],
  [/((?:api[_-]?key|token|secret|password|passwd|auth|authorization)\s*[:=]\s*['"]?)[^\s'",;&]+/gi, '$1***REDACTED***']
]

/** Redacts API keys, tokens, passwords, and bearer credentials before persisting audit entries. */
export function redactSensitiveAuditText(text: string): string {
  let out = text
  for (const [pattern, replacement] of SECRET_PATTERNS) {
    out = out.replace(pattern, replacement)
  }
  return out.length > 800 ? `${out.slice(0, 800)}…` : out
}

/**
 * Classifies whether an approval request is high-risk / dangerous (subject to 5-min auto-reject timeout)
 * versus normal write/exec (stays suspended awaiting user return).
 */
export function isDangerousApprovalRequest(toolName: string, summary: string): boolean {
  return DANGEROUS_TOOL_RE.test(`${toolName} ${summary}`)
}

export class PermissionAuditLog {
  private readonly filePath: string

  constructor(dataDir: string) {
    this.filePath = path.join(dataDir, 'permission-audit.jsonl')
  }

  private rotateIfNeeded(): void {
    try {
      if (!fs.existsSync(this.filePath)) return
      const stat = fs.statSync(this.filePath)
      if (stat.size >= MAX_AUDIT_BYTES) {
        const backupPath = `${this.filePath}.1`
        try {
          if (fs.existsSync(backupPath)) fs.unlinkSync(backupPath)
        } catch {
          // ignore
        }
        fs.renameSync(this.filePath, backupPath)
      }
    } catch {
      // ignore rotation errors
    }
  }

  record(entry: PermissionAuditEntry): void {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true })
      this.rotateIfNeeded()
      const sanitized: PermissionAuditEntry = {
        ...entry,
        summary: redactSensitiveAuditText(entry.summary)
      }
      fs.appendFileSync(this.filePath, `${JSON.stringify(sanitized)}\n`, 'utf8')
    } catch {
      // Non-fatal: audit logging must never break tool execution
    }
  }

  listRecent(sessionId?: string, limit = 50): PermissionAuditEntry[] {
    try {
      if (!fs.existsSync(this.filePath)) return []
      const stat = fs.statSync(this.filePath)
      const readLen = Math.min(stat.size, TAIL_READ_BYTES)
      const start = Math.max(0, stat.size - readLen)
      const buf = Buffer.alloc(readLen)
      const fd = fs.openSync(this.filePath, 'r')
      try {
        fs.readSync(fd, buf, 0, readLen, start)
      } finally {
        fs.closeSync(fd)
      }
      const raw = buf.toString('utf8')
      const lines = (start > 0 ? raw.slice(raw.indexOf('\n') + 1) : raw)
        .trim()
        .split('\n')
        .filter(Boolean)
      const parsed: PermissionAuditEntry[] = []
      for (let i = lines.length - 1; i >= 0 && parsed.length < limit; i--) {
        try {
          const item = JSON.parse(lines[i]) as PermissionAuditEntry
          if (!sessionId || item.sessionId === sessionId) {
            parsed.push(item)
          }
        } catch {
          // skip malformed line
        }
      }
      return parsed
    } catch {
      return []
    }
  }

  purgeSession(sessionId: string): void {
    try {
      if (!fs.existsSync(this.filePath)) return
      const lines = fs.readFileSync(this.filePath, 'utf8').split('\n').filter(Boolean)
      const kept = lines.filter((line) => {
        try {
          const item = JSON.parse(line) as { sessionId?: string }
          return item.sessionId !== sessionId
        } catch {
          return false
        }
      })
      fs.writeFileSync(this.filePath, kept.length > 0 ? `${kept.join('\n')}\n` : '', 'utf8')
    } catch {
      // non-fatal
    }
  }
}
