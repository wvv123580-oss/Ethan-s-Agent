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

const DANGEROUS_TOOL_RE =
  /(?:delete_file|rm\s+-rf|del\s+\/s|remove-item.*-recurse|git\s+push\s+.*--force|git\s+reset\s+--hard|npm\s+install|pnpm\s+(?:add|install)|pip\s+install|curl\s+.*\|\s*(?:sh|bash))/i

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

  record(entry: PermissionAuditEntry): void {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true })
      fs.appendFileSync(this.filePath, `${JSON.stringify(entry)}\n`, 'utf8')
    } catch {
      // Non-fatal: audit logging must never break tool execution
    }
  }

  listRecent(sessionId?: string, limit = 50): PermissionAuditEntry[] {
    try {
      if (!fs.existsSync(this.filePath)) return []
      const lines = fs.readFileSync(this.filePath, 'utf8').trim().split('\n').filter(Boolean)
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
}
