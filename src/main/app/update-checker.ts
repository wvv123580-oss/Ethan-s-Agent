export interface UpdateCheckResult {
  hasUpdate: boolean
  currentVersion: string
  latestVersion?: string
  releaseUrl?: string
  checkedAt: number
}

const RELEASE_API_URL = 'https://api.github.com/repos/wvv123580-oss/Ethan-s-Agent/releases/latest'
const CACHE_TTL_MS = 24 * 60 * 60 * 1000
let cachedResult: { result: UpdateCheckResult; expiresAt: number } | null = null

export function compareSemver(a: string, b: string): number {
  const parse = (v: string): [number, number, number] => {
    const clean = v.trim().replace(/^v/i, '').split('-')[0]
    const parts = clean.split('.').map((n) => Number.parseInt(n, 10) || 0)
    return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0]
  }
  const [a1, a2, a3] = parse(a)
  const [b1, b2, b3] = parse(b)
  if (a1 !== b1) return a1 > b1 ? 1 : -1
  if (a2 !== b2) return a2 > b2 ? 1 : -1
  if (a3 !== b3) return a3 > b3 ? 1 : -1
  return 0
}

async function getFetch(): Promise<typeof fetch> {
  if (process.versions?.electron) {
    try {
      const electron = await import('electron')
      if (electron.net && typeof electron.net.fetch === 'function') {
        return electron.net.fetch.bind(electron.net) as unknown as typeof fetch
      }
    } catch {
      // fallback
    }
  }
  return fetch
}

export async function checkLatestGithubRelease(
  currentVersion: string,
  force = false
): Promise<UpdateCheckResult> {
  const now = Date.now()
  if (!force && cachedResult && cachedResult.expiresAt > now) {
    return cachedResult.result
  }

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 5000)
  try {
    const runtimeFetch = await getFetch()
    const res = await runtimeFetch(RELEASE_API_URL, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': `Ethans-Agent/${currentVersion}`
      },
      signal: controller.signal
    })
    if (!res.ok) {
      return { hasUpdate: false, currentVersion, checkedAt: now }
    }
    const data = (await res.json()) as { tag_name?: string; html_url?: string }
    const latestVersion = typeof data.tag_name === 'string' ? data.tag_name.replace(/^v/i, '').trim() : undefined
    const hasUpdate = Boolean(latestVersion && compareSemver(latestVersion, currentVersion) > 0)
    const result: UpdateCheckResult = {
      hasUpdate,
      currentVersion,
      latestVersion,
      releaseUrl: data.html_url || 'https://github.com/wvv123580-oss/Ethan-s-Agent/releases',
      checkedAt: now
    }
    cachedResult = { result, expiresAt: now + CACHE_TTL_MS }
    return result
  } catch {
    return { hasUpdate: false, currentVersion, checkedAt: now }
  } finally {
    clearTimeout(timer)
  }
}
