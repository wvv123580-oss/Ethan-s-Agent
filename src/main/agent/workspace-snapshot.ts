import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const IGNORED_DIRS = new Set([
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
  '.cache'
])

interface CachedSnapshot {
  text: string
  expiresAt: number
}

interface CachedGitSummary {
  text: string | null
  expiresAt: number
  refreshing: boolean
}

const snapshotCache = new Map<string, CachedSnapshot>()
const gitCache = new Map<string, CachedGitSummary>()
const CACHE_TTL_MS = 30_000

export function clearWorkspaceSnapshotCache(): void {
  snapshotCache.clear()
  gitCache.clear()
}

export function buildRuntimeEnvironmentHint(defaultShell: 'powershell' | 'cmd' | 'bash' = 'powershell'): string {
  const platform = os.platform()
  if (platform === 'win32') {
    const shellHint =
      defaultShell === 'cmd'
        ? 'Windows CMD'
        : defaultShell === 'bash'
          ? 'Git Bash (Windows)'
          : 'Windows PowerShell（注意：PowerShell 5.1 不支持 `&&` 链式连接，请使用 `;` 或 `; if ($LASTEXITCODE -eq 0) { ... }`；如遇执行策略拦截 `pnpm`/`npm`，请优先使用 `pnpm.cmd` / `npm.cmd`）'
    return `操作系统：Windows (${os.arch()})；默认终端：${shellHint}`
  }
  if (platform === 'darwin') {
    return `操作系统：macOS (${os.arch()})；默认终端：zsh/bash`
  }
  return `操作系统：Linux (${os.arch()})；默认终端：bash`
}

function detectTechStack(workspaceRoot: string): string[] {
  const stack: string[] = []
  const pkgPath = path.join(workspaceRoot, 'package.json')
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as {
        name?: string
        dependencies?: Record<string, string>
        devDependencies?: Record<string, string>
        scripts?: Record<string, string>
      }
      const allDeps = { ...pkg.dependencies, ...pkg.devDependencies }
      const known: Array<[string, string]> = [
        ['electron', 'Electron'],
        ['react', 'React'],
        ['vue', 'Vue'],
        ['next', 'Next.js'],
        ['vite', 'Vite'],
        ['typescript', 'TypeScript'],
        ['tailwindcss', 'Tailwind CSS'],
        ['vitest', 'Vitest'],
        ['jest', 'Jest'],
        ['express', 'Express'],
        ['fastify', 'Fastify']
      ]
      const hits = known.filter(([dep]) => Boolean(allDeps[dep])).map(([, label]) => label)
      stack.push(hits.length > 0 ? `Node.js (${hits.join(' / ')})` : 'Node.js')

      const scriptKeys = Object.keys(pkg.scripts ?? {}).slice(0, 8)
      if (scriptKeys.length > 0) {
        stack.push(`常用脚本：${scriptKeys.join(', ')}`)
      }
    } catch {
      stack.push('Node.js')
    }
  }
  if (fs.existsSync(path.join(workspaceRoot, 'pyproject.toml')) || fs.existsSync(path.join(workspaceRoot, 'requirements.txt'))) {
    stack.push('Python')
  }
  if (fs.existsSync(path.join(workspaceRoot, 'Cargo.toml'))) {
    stack.push('Rust')
  }
  if (fs.existsSync(path.join(workspaceRoot, 'go.mod'))) {
    stack.push('Go')
  }
  return stack
}

function listTopLevelEntries(workspaceRoot: string, maxEntries = 35): string[] {
  try {
    const entries = fs
      .readdirSync(workspaceRoot, { withFileTypes: true })
      .filter((e) => !IGNORED_DIRS.has(e.name) && !e.name.startsWith('.DS_Store'))
      .sort((a, b) => {
        if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1
        return a.name.localeCompare(b.name)
      })
    const formatted = entries.slice(0, maxEntries).map((e) => (e.isDirectory() ? `${e.name}/` : e.name))
    if (entries.length > maxEntries) {
      formatted.push(`...（其余 ${entries.length - maxEntries} 项）`)
    }
    return formatted
  } catch {
    return []
  }
}

function execGitAsync(args: string[], cwd: string): Promise<string | null> {
  return new Promise((resolve) => {
    execFile('git', args, { cwd, timeout: 1500, windowsHide: true }, (err, stdout) => {
      if (err) {
        resolve(null)
        return
      }
      resolve(stdout.trim())
    })
  })
}

/**
 * Non-blocking Git summary: returns last cached value immediately and refreshes asynchronously
 * so Electron's main process never stalls on slow Git status calls.
 */
export function getCachedGitSummary(workspaceRoot: string | null): string | null {
  if (!workspaceRoot || !fs.existsSync(path.join(workspaceRoot, '.git'))) return null
  const now = Date.now()
  const existing = gitCache.get(workspaceRoot)
  if (existing && existing.expiresAt > now) {
    return existing.text
  }
  if (!existing?.refreshing) {
    const entry: CachedGitSummary = {
      text: existing?.text ?? null,
      expiresAt: existing?.expiresAt ?? 0,
      refreshing: true
    }
    gitCache.set(workspaceRoot, entry)
    void Promise.all([
      execGitAsync(['rev-parse', '--abbrev-ref', 'HEAD'], workspaceRoot),
      execGitAsync(['status', '--porcelain'], workspaceRoot)
    ]).then(([branch, statusRaw]) => {
      if (branch) {
        const changedCount = statusRaw ? statusRaw.split(/\r?\n/).filter(Boolean).length : 0
        entry.text =
          changedCount > 0
            ? `Git 分支：\`${branch}\`（${changedCount} 处未提交改动）`
            : `Git 分支：\`${branch}\`（工作树干净）`
      }
      entry.expiresAt = Date.now() + CACHE_TTL_MS
      entry.refreshing = false
    })
  }
  return existing?.text ?? null
}

/**
 * Static cache-friendly workspace snapshot (OS, shell, tech stack, top-level structure).
 * Deliberately excludes volatile Git dirty counts so static system prompt prefixes stay immutable across edits.
 */
export function buildWorkspaceSnapshot(
  workspaceRoot: string | null,
  defaultShell: 'powershell' | 'cmd' | 'bash' = 'powershell'
): string {
  const cacheKey = `${workspaceRoot ?? 'general'}::${defaultShell}`
  const cached = snapshotCache.get(cacheKey)
  if (cached && cached.expiresAt > Date.now()) {
    return cached.text
  }

  const lines: string[] = [buildRuntimeEnvironmentHint(defaultShell)]
  if (workspaceRoot && fs.existsSync(workspaceRoot)) {
    const stack = detectTechStack(workspaceRoot)
    if (stack.length > 0) {
      lines.push(`项目栈：${stack.join('；')}`)
    }
    // Kick off async Git refresh for dynamic tail without blocking main thread
    getCachedGitSummary(workspaceRoot)
    const entries = listTopLevelEntries(workspaceRoot)
    if (entries.length > 0) {
      lines.push(`顶层目录结构：${entries.join(', ')}`)
    }
  }

  const text = lines.join('\n')
  snapshotCache.set(cacheKey, { text, expiresAt: Date.now() + CACHE_TTL_MS })
  return text
}
