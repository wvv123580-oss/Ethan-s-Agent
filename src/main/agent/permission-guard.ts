import fs from 'node:fs'
import path from 'node:path'
import type { PermissionMode } from '../../shared/types/agent'
import type { ToolRiskLevel } from '../../shared/types/tool'

export interface PathResolution {
  resolvedPath: string
  isInsideWorkspace: boolean
}

function realpathOrNearestAncestor(targetPath: string): string {
  const abs = path.resolve(targetPath)
  const missingSegments: string[] = []
  let probe = abs

  for (;;) {
    if (fs.existsSync(probe)) {
      try {
        const realBase = fs.realpathSync(probe)
        return missingSegments.length > 0 ? path.join(realBase, ...missingSegments) : realBase
      } catch {
        return abs
      }
    }
    const parent = path.dirname(probe)
    if (parent === probe) {
      return abs
    }
    missingSegments.unshift(path.basename(probe))
    probe = parent
  }
}

export function resolveWorkspacePath(
  targetPath: string,
  workspaceRoot: string | null
): PathResolution {
  const candidate = workspaceRoot
    ? path.resolve(workspaceRoot, targetPath)
    : path.resolve(targetPath)
  const resolvedPath = realpathOrNearestAncestor(candidate)

  if (!workspaceRoot) {
    return { resolvedPath, isInsideWorkspace: false }
  }

  const resolvedRoot = realpathOrNearestAncestor(workspaceRoot)
  const normRoot = process.platform === 'win32' ? resolvedRoot.toLowerCase() : resolvedRoot
  const normTarget = process.platform === 'win32' ? resolvedPath.toLowerCase() : resolvedPath

  const isInsideWorkspace =
    normTarget === normRoot ||
    normTarget.startsWith(normRoot.endsWith(path.sep) ? normRoot : normRoot + path.sep)

  return { resolvedPath, isInsideWorkspace }
}

const CATASTROPHIC_PATTERNS: RegExp[] = [
  /(?:^|\s)rm\s+-[a-z]*r[a-z]*f[a-z]*\s+(?:\/|~|\*|C:\\|C:\/)/i,
  /(?:^|\s)del\s+\/[a-z]*[fsq][a-z]*\s+C:\\/i,
  /(?:^|\s)Remove-Item\b.*\bC:\\(?:\s|$|\*)/i,
  /(?:^|\s)format\s+[a-z]:/i,
  /(?:^|\s)diskpart(?:\s|$)/i,
  /(?:^|\s)mkfs(?:\.[a-z0-9]+)?\s+/i,
  />\s*\/dev\/sd[a-z]/i
]

export function isCatastrophicCommand(command: string): boolean {
  const trimmed = command.trim()
  return CATASTROPHIC_PATTERNS.some((re) => re.test(trimmed))
}

export function extractCommandPrefix(command: string): string {
  const tokens = command.trim().split(/\s+/).filter(Boolean)
  if (tokens.length === 0) return ''
  if (tokens.length === 1) return tokens[0]
  // e.g., "pnpm vitest run ..." -> "pnpm vitest *"
  const twoTokenCmds = new Set(['pnpm', 'npm', 'yarn', 'npx', 'git', 'cargo', 'uv', 'python', 'docker'])
  if (twoTokenCmds.has(tokens[0].toLowerCase())) {
    return `${tokens[0]} ${tokens[1]} *`
  }
  return `${tokens[0]} *`
}

const SHELL_CHAIN_OR_REDIRECT_RE = /&&|\|\||[;|`<>]|\$\(|[\r\n]/

export function matchesWhitelist(command: string, whitelist: string[]): boolean {
  const normalized = command.trim()
  if (!normalized || SHELL_CHAIN_OR_REDIRECT_RE.test(normalized)) {
    return false
  }
  for (const pattern of whitelist) {
    const p = pattern.trim()
    if (!p) continue
    if (p.endsWith(' *')) {
      const prefix = p.slice(0, -2)
      if (normalized === prefix || normalized.startsWith(prefix + ' ')) return true
    } else if (normalized === p || normalized.startsWith(p + ' ')) {
      return true
    }
  }
  return false
}

export type PermissionDecision = 'allow' | 'ask' | 'deny'

export function evaluatePermission(params: {
  mode: PermissionMode
  toolName: string
  riskLevel: ToolRiskLevel
  isInsideWorkspace: boolean
  hasWorkspaceRoot: boolean
  command?: string
  whitelist: string[]
}): PermissionDecision {
  if (params.riskLevel === 'exec' && params.command && isCatastrophicCommand(params.command)) {
    return 'deny'
  }

  // Read and network search/fetch are always safe to auto-allow unless outside workspace read in ask mode
  if (params.riskLevel === 'read' || params.riskLevel === 'network') {
    if (params.mode === 'ask' && params.riskLevel === 'read' && params.hasWorkspaceRoot && !params.isInsideWorkspace) {
      return 'ask'
    }
    return 'allow'
  }

  if (params.mode === 'auto') {
    return 'allow'
  }

  if (params.mode === 'ask') {
    return 'ask'
  }

  // Standard mode:
  // - memory_save => allow (user-safe local memory persistence)
  // - write/edit inside mounted workspace => allow (protected by Snapshot undo)
  // - delete, outside-workspace writes, or exec => ask (unless exec matches whitelist)
  if (params.toolName === 'memory_save') {
    return 'allow'
  }

  if (params.riskLevel === 'write') {
    return params.hasWorkspaceRoot && params.isInsideWorkspace ? 'allow' : 'ask'
  }

  if (params.riskLevel === 'delete') {
    return 'ask'
  }

  if (params.riskLevel === 'exec') {
    if (params.command && matchesWhitelist(params.command, params.whitelist)) {
      return 'allow'
    }
    return 'ask'
  }

  return 'ask'
}
