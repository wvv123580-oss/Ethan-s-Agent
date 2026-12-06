import { execFileSync } from 'node:child_process'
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

const snapshotCache = new Map<string, CachedSnapshot>()
const CACHE_TTL_MS = 30_000

export function clearWorkspaceSnapshotCache(): void {
  snapshotCache.clear()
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

function getFastGitSummary(workspaceRoot: string): string | null {
  if (!fs.existsSync(path.join(workspaceRoot, '.git'))) return null
  try {
    const branch = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
      cwd: workspaceRoot,
      timeout: 800,
      stdio: ['ignore', 'pipe', 'ignore']
    })
      .toString('utf8')
      .trim()
    const statusRaw = execFileSync('git', ['status', '--porcelain'], {
      cwd: workspaceRoot,
      timeout: 800,
      stdio: ['ignore', 'pipe', 'ignore']
    })
      .toString('utf8')
      .trim()
    const changedCount = statusRaw ? statusRaw.split(/\r?\n/).filter(Boolean).length : 0
    return changedCount > 0
      ? `Git 分支：\`${branch}\`（${changedCount} 处未提交改动）`
      : `Git 分支：\`${branch}\`（工作树干净）`
  } catch {
    return null
  }
}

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
    const git = getFastGitSummary(workspaceRoot)
    if (git) {
      lines.push(git)
    }
    const entries = listTopLevelEntries(workspaceRoot)
    if (entries.length > 0) {
      lines.push(`顶层目录结构：${entries.join(', ')}`)
    }
  }

  const text = lines.join('\n')
  snapshotCache.set(cacheKey, { text, expiresAt: Date.now() + CACHE_TTL_MS })
  return text
}
