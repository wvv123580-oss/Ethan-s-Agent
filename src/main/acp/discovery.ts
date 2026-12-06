import { execFile, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type {
  AntigravityDesktopInfo,
  AntigravityDiscoveryInfo
} from '../../shared/types/acp'

function getWindowsDesktopCandidates(env: NodeJS.ProcessEnv, home: string): string[] {
  const localAppData = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local')
  const programFiles = env.ProgramFiles || 'C:\\Program Files'
  const programFilesX86 = env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)'
  return [
    path.join(localAppData, 'Programs', 'antigravity'),
    path.join(localAppData, 'Programs', 'Antigravity'),
    path.join(localAppData, 'Google', 'Antigravity'),
    path.join(programFiles, 'Antigravity'),
    path.join(programFiles, 'Google', 'Antigravity'),
    path.join(programFilesX86, 'Antigravity')
  ]
}

function getMacDesktopCandidates(home: string): string[] {
  return [
    '/Applications/Antigravity.app',
    path.join(home, 'Applications', 'Antigravity.app')
  ]
}

function getLinuxDesktopCandidates(home: string): string[] {
  return [
    '/opt/Antigravity',
    '/opt/antigravity',
    '/usr/share/antigravity',
    path.join(home, '.local', 'share', 'antigravity')
  ]
}

function readDesktopVersion(installDir: string): string | undefined {
  const versionCandidates = [
    path.join(installDir, 'version'),
    path.join(installDir, 'resources', 'version'),
    path.join(installDir, 'Contents', 'Resources', 'version')
  ]
  for (const vf of versionCandidates) {
    try {
      if (fs.existsSync(vf) && fs.statSync(vf).isFile()) {
        const raw = fs.readFileSync(vf, 'utf8').trim()
        if (raw) return raw.split(/\r?\n/)[0].trim()
      }
    } catch {
      // Ignore unreadable version file
    }
  }
  return undefined
}

function findBundledCliInDesktop(installDir: string, platform: NodeJS.Platform): string | undefined {
  const candidates =
    platform === 'win32'
      ? [
          path.join(installDir, 'bin', 'agy.cmd'),
          path.join(installDir, 'bin', 'agy.exe'),
          path.join(installDir, 'bin', 'antigravity.cmd'),
          path.join(installDir, 'resources', 'bin', 'agy.exe'),
          path.join(installDir, 'resources', 'bin', 'agy.cmd')
        ]
      : platform === 'darwin'
        ? [
            path.join(installDir, 'Contents', 'Resources', 'app', 'bin', 'agy'),
            path.join(installDir, 'Contents', 'Resources', 'bin', 'agy'),
            path.join(installDir, 'Contents', 'MacOS', 'agy')
          ]
        : [
            path.join(installDir, 'bin', 'agy'),
            path.join(installDir, 'resources', 'bin', 'agy')
          ]

  for (const p of candidates) {
    try {
      if (fs.existsSync(p) && fs.statSync(p).isFile()) return p
    } catch {
      // Ignore
    }
  }
  return undefined
}

export function detectAntigravityDesktop(options?: {
  platform?: NodeJS.Platform
  env?: NodeJS.ProcessEnv
  homeDir?: string
  extraDirs?: string[]
}): AntigravityDesktopInfo {
  const platform = options?.platform ?? process.platform
  const env = options?.env ?? process.env
  const home = options?.homeDir ?? os.homedir()
  const dataDir = path.join(home, '.gemini', 'antigravity')
  const dataDirExists = fs.existsSync(dataDir)

  const candidates = [
    ...(options?.extraDirs ?? []),
    ...(platform === 'win32'
      ? getWindowsDesktopCandidates(env, home)
      : platform === 'darwin'
        ? getMacDesktopCandidates(home)
        : getLinuxDesktopCandidates(home))
  ]

  const seen = new Set<string>()
  for (const dir of candidates) {
    const normalized = path.resolve(dir).toLowerCase()
    if (seen.has(normalized)) continue
    seen.add(normalized)

    try {
      if (!fs.existsSync(dir)) continue
      const exePath =
        platform === 'win32'
          ? path.join(dir, 'Antigravity.exe')
          : platform === 'darwin'
            ? path.join(dir, 'Contents', 'MacOS', 'Antigravity')
            : path.join(dir, 'antigravity')

      if (fs.existsSync(exePath)) {
        return {
          detected: true,
          installDir: dir,
          executablePath: exePath,
          version: readDesktopVersion(dir),
          dataDir,
          dataDirExists,
          bundledBinPath: findBundledCliInDesktop(dir, platform)
        }
      }
    } catch {
      // Continue scanning
    }
  }

  return {
    detected: false,
    dataDir,
    dataDirExists
  }
}

function getStandardCliCandidates(
  platform: NodeJS.Platform,
  env: NodeJS.ProcessEnv,
  home: string
): string[] {
  if (platform === 'win32') {
    const localAppData = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local')
    const appData = env.APPDATA || path.join(home, 'AppData', 'Roaming')
    return [
      path.join(localAppData, 'agy', 'bin', 'agy.exe'),
      path.join(localAppData, 'agy', 'agy.exe'),
      path.join(localAppData, 'Programs', 'agy', 'agy.exe'),
      path.join(home, '.antigravity', 'bin', 'agy.exe'),
      path.join(home, '.local', 'bin', 'agy.exe'),
      path.join(home, '.gemini', 'antigravity-cli', 'bin', 'agy.exe'),
      path.join(appData, 'npm', 'agy.cmd')
    ]
  }
  return [
    path.join(home, '.local', 'bin', 'agy'),
    path.join(home, '.antigravity', 'bin', 'agy'),
    '/opt/homebrew/bin/agy',
    '/usr/local/bin/agy'
  ]
}

export function normalizeWindowsExecutablePath(
  candidate: string,
  platform: NodeJS.Platform = process.platform
): string {
  const trimmed = candidate.trim()
  if (platform !== 'win32' || !trimmed) return trimmed
  if (path.extname(trimmed)) return trimmed

  for (const ext of ['.exe', '.com', '.cmd', '.bat']) {
    const withExt = `${trimmed}${ext}`
    try {
      if (fs.existsSync(withExt) && fs.statSync(withExt).isFile()) {
        return withExt
      }
    } catch {
      // Ignore unreadable candidate
    }
  }
  return trimmed
}

export function resolveAcpSpawnSpec(
  command: string,
  args: string[],
  platform: NodeJS.Platform = process.platform,
  comSpec: string = process.env.ComSpec || 'cmd.exe'
): { file: string; args: string[]; shell: boolean; resolvedCommand: string } {
  const resolvedCommand = normalizeWindowsExecutablePath(command, platform)
  if (platform === 'win32') {
    const isBatchShim = /\.(cmd|bat)$/i.test(resolvedCommand)
    const isBareName = !resolvedCommand.includes('\\') && !resolvedCommand.includes('/')
    if (isBatchShim || isBareName) {
      return {
        file: comSpec,
        args: ['/d', '/c', resolvedCommand, ...args],
        shell: false,
        resolvedCommand
      }
    }
  }
  return {
    file: resolvedCommand,
    args,
    shell: false,
    resolvedCommand
  }
}

function rankWindowsPathHit(filePath: string): number {
  const ext = path.extname(filePath).toLowerCase()
  if (ext === '.exe') return 0
  if (ext === '.com') return 1
  if (ext === '.cmd') return 2
  if (ext === '.bat') return 3
  return 4
}

export function selectPreferredPathHit(
  candidates: string[],
  platform: NodeJS.Platform = process.platform
): string | undefined {
  const cleaned = candidates.map((s) => s.trim()).filter(Boolean)
  if (cleaned.length === 0) return undefined
  if (platform !== 'win32') return cleaned[0]

  const sorted = [...cleaned].sort((a, b) => rankWindowsPathHit(a) - rankWindowsPathHit(b))
  return normalizeWindowsExecutablePath(sorted[0], platform)
}

function probeBinaryVersion(binary: string): Promise<{ ok: boolean; version?: string }> {
  return new Promise((resolve) => {
    try {
      const spec = resolveAcpSpawnSpec(binary, ['--version'])
      const child = spawn(spec.file, spec.args, {
        shell: spec.shell,
        windowsHide: true
      })
      let out = ''
      let errOut = ''
      const timer = setTimeout(() => {
        try {
          child.kill()
        } catch {
          // ignore
        }
        resolve({ ok: false })
      }, 4500)

      child.stdout.on('data', (d: Buffer) => {
        out += d.toString('utf8')
      })
      child.stderr.on('data', (d: Buffer) => {
        errOut += d.toString('utf8')
      })
      child.on('error', () => {
        clearTimeout(timer)
        resolve({ ok: false })
      })
      child.on('close', (code) => {
        clearTimeout(timer)
        const line = (out || errOut).trim().split(/\r?\n/)[0] || undefined
        resolve({ ok: code === 0, version: line })
      })
    } catch {
      resolve({ ok: false })
    }
  })
}

function findInPath(cmdName: string): Promise<string | undefined> {
  return new Promise((resolve) => {
    const tool = process.platform === 'win32' ? 'where.exe' : 'which'
    execFile(tool, [cmdName], { windowsHide: true, timeout: 4000 }, (err, stdout) => {
      if (err || !stdout) {
        resolve(undefined)
        return
      }
      const preferred = selectPreferredPathHit(stdout.split(/\r?\n/), process.platform)
      resolve(preferred)
    })
  })
}

export async function discoverAntigravityInstallations(options?: {
  configuredCommand?: string
  extraDesktopDirs?: string[]
}): Promise<AntigravityDiscoveryInfo> {
  const desktop = detectAntigravityDesktop({ extraDirs: options?.extraDesktopDirs })
  const conversationServiceAvailable = Boolean(
    process.env.ANTIGRAVITY_LS_ADDRESS && process.env.ANTIGRAVITY_CSRF_TOKEN
  )

  const configured = options?.configuredCommand?.trim()
  const isCustomPath = Boolean(
    configured && configured !== 'agy' && (configured.includes('\\') || configured.includes('/'))
  )

  // 1. Custom explicit path configured by user
  if (isCustomPath && configured && fs.existsSync(configured)) {
    // Avoid executing GUI Antigravity.exe with --version (which could open a GUI window)
    if (path.basename(configured).toLowerCase() === 'antigravity.exe') {
      return {
        desktop: {
          ...desktop,
          detected: true,
          executablePath: configured,
          installDir: path.dirname(configured),
          version: readDesktopVersion(path.dirname(configured)) ?? desktop.version
        },
        cliDetected: false,
        conversationServiceAvailable,
        scannedAt: Date.now()
      }
    }
    const probed = await probeBinaryVersion(configured)
    if (probed.ok) {
      return {
        desktop,
        cliDetected: true,
        resolvedAcpCommand: configured,
        cliSource: 'custom',
        cliVersion: probed.version,
        conversationServiceAvailable,
        scannedAt: Date.now()
      }
    }
  }

  // 2. Bundled CLI inside detected Antigravity Desktop installation
  if (desktop.bundledBinPath) {
    const probed = await probeBinaryVersion(desktop.bundledBinPath)
    if (probed.ok) {
      return {
        desktop,
        cliDetected: true,
        resolvedAcpCommand: desktop.bundledBinPath,
        cliSource: 'desktop-bin',
        cliVersion: probed.version,
        conversationServiceAvailable,
        scannedAt: Date.now()
      }
    }
  }

  // 3. System PATH lookup for `agy`
  const pathHit = await findInPath(configured && !isCustomPath ? configured : 'agy')
  if (pathHit) {
    const probed = await probeBinaryVersion(pathHit)
    if (probed.ok) {
      return {
        desktop,
        cliDetected: true,
        resolvedAcpCommand: pathHit,
        cliSource: 'path',
        cliVersion: probed.version,
        conversationServiceAvailable,
        scannedAt: Date.now()
      }
    }
  }

  // 4. Standard user-level CLI install directories
  for (const candidate of getStandardCliCandidates(process.platform, process.env, os.homedir())) {
    if (fs.existsSync(candidate)) {
      const probed = await probeBinaryVersion(candidate)
      if (probed.ok) {
        return {
          desktop,
          cliDetected: true,
          resolvedAcpCommand: candidate,
          cliSource: 'local-install',
          cliVersion: probed.version,
          conversationServiceAvailable,
          scannedAt: Date.now()
        }
      }
    }
  }

  return {
    desktop,
    cliDetected: false,
    conversationServiceAvailable,
    scannedAt: Date.now()
  }
}

export function getOfficialAgyInstallCommand(platform: NodeJS.Platform = process.platform): string {
  if (platform === 'win32') {
    return 'irm https://antigravity.google/cli/install.ps1 | iex'
  }
  return 'curl -fsSL https://antigravity.google/cli/install.sh | bash'
}

export function installOfficialAgyCli(): Promise<{ ok: boolean; output: string }> {
  return new Promise((resolve) => {
    const cmd = getOfficialAgyInstallCommand()
    const isWin = process.platform === 'win32'
    const child = isWin
      ? spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', cmd], {
          windowsHide: true
        })
      : spawn('bash', ['-lc', cmd])

    let out = ''
    const timer = setTimeout(() => {
      try {
        child.kill()
      } catch {
        // ignore
      }
      resolve({ ok: false, output: `${out}\n安装超时（超过 120 秒）`.trim() })
    }, 120000)

    child.stdout.on('data', (d: Buffer) => {
      out += d.toString('utf8')
    })
    child.stderr.on('data', (d: Buffer) => {
      out += d.toString('utf8')
    })
    child.on('error', (err) => {
      clearTimeout(timer)
      resolve({ ok: false, output: err.message })
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({
        ok: code === 0,
        output: out.trim() || (code === 0 ? '安装完成' : `安装脚本退出码: ${code}`)
      })
    })
  })
}

function getStandardCodexAcpCandidates(
  platform: NodeJS.Platform,
  env: NodeJS.ProcessEnv,
  home: string
): string[] {
  if (platform === 'win32') {
    const localAppData = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local')
    const appData = env.APPDATA || path.join(home, 'AppData', 'Roaming')
    return [
      path.join(appData, 'npm', 'codex-acp.cmd'),
      path.join(appData, 'npm', 'codex-acp.exe'),
      path.join(localAppData, 'pnpm', 'codex-acp.cmd'),
      path.join(localAppData, 'pnpm', 'codex-acp.exe'),
      path.join(localAppData, 'Programs', 'codex-acp', 'codex-acp.exe'),
      path.join(home, '.local', 'bin', 'codex-acp.exe'),
      path.join(home, '.cargo', 'bin', 'codex-acp.exe')
    ]
  }
  return [
    path.join(home, '.local', 'bin', 'codex-acp'),
    path.join(home, '.npm-global', 'bin', 'codex-acp'),
    path.join(home, '.cargo', 'bin', 'codex-acp'),
    '/opt/homebrew/bin/codex-acp',
    '/usr/local/bin/codex-acp'
  ]
}

export async function discoverCodexAcpInstallations(options?: {
  configuredCommand?: string
}): Promise<AntigravityDiscoveryInfo> {
  const emptyDesktop: AntigravityDesktopInfo = {
    detected: false,
    dataDir: path.join(os.homedir(), '.codex'),
    dataDirExists: fs.existsSync(path.join(os.homedir(), '.codex'))
  }

  const configured = options?.configuredCommand?.trim()
  const isCustomPath = Boolean(
    configured &&
      configured !== 'codex-acp' &&
      (configured.includes('\\') || configured.includes('/'))
  )

  // 1. Custom explicit path configured by user
  if (isCustomPath && configured) {
    const normalizedConfigured = normalizeWindowsExecutablePath(configured)
    if (fs.existsSync(normalizedConfigured)) {
      const probed = await probeBinaryVersion(normalizedConfigured)
      if (probed.ok) {
        return {
          desktop: emptyDesktop,
          cliDetected: true,
          resolvedAcpCommand: normalizedConfigured,
          cliSource: 'custom',
          cliVersion: probed.version,
          conversationServiceAvailable: false,
          scannedAt: Date.now()
        }
      }
    }
  }

  // 2. System PATH lookup for configured command or `codex-acp`
  const lookupName = configured && !isCustomPath ? configured : 'codex-acp'
  const pathHit = await findInPath(lookupName)
  if (pathHit) {
    const probed = await probeBinaryVersion(pathHit)
    if (probed.ok) {
      return {
        desktop: emptyDesktop,
        cliDetected: true,
        resolvedAcpCommand: pathHit,
        cliSource: 'path',
        cliVersion: probed.version,
        conversationServiceAvailable: false,
        scannedAt: Date.now()
      }
    }
  }

  // 3. Standard global npm / pnpm / local binary directories
  for (const candidate of getStandardCodexAcpCandidates(
    process.platform,
    process.env,
    os.homedir()
  )) {
    if (fs.existsSync(candidate)) {
      const probed = await probeBinaryVersion(candidate)
      if (probed.ok) {
        return {
          desktop: emptyDesktop,
          cliDetected: true,
          resolvedAcpCommand: candidate,
          cliSource: 'local-install',
          cliVersion: probed.version,
          conversationServiceAvailable: false,
          scannedAt: Date.now()
        }
      }
    }
  }

  return {
    desktop: emptyDesktop,
    cliDetected: false,
    conversationServiceAvailable: false,
    scannedAt: Date.now()
  }
}

export function getOfficialCodexAcpInstallCommand(): string {
  return 'npm install -g @agentclientprotocol/codex-acp'
}

export function installOfficialCodexAcpCli(): Promise<{ ok: boolean; output: string }> {
  return new Promise((resolve) => {
    const isWin = process.platform === 'win32'
    const child = isWin
      ? spawn('cmd.exe', ['/c', 'npm', 'install', '-g', '@agentclientprotocol/codex-acp'], {
          windowsHide: true
        })
      : spawn('npm', ['install', '-g', '@agentclientprotocol/codex-acp'])

    let out = ''
    const timer = setTimeout(() => {
      try {
        child.kill()
      } catch {
        // ignore
      }
      resolve({ ok: false, output: `${out}\n安装超时（超过 120 秒）`.trim() })
    }, 120000)

    child.stdout.on('data', (d: Buffer) => {
      out += d.toString('utf8')
    })
    child.stderr.on('data', (d: Buffer) => {
      out += d.toString('utf8')
    })
    child.on('error', (err) => {
      clearTimeout(timer)
      resolve({ ok: false, output: err.message })
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({
        ok: code === 0,
        output: out.trim() || (code === 0 ? '安装完成' : `安装进程退出码: ${code}`)
      })
    })
  })
}
