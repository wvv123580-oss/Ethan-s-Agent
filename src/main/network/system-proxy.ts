import { execFileSync } from 'node:child_process'

const PROXY_CACHE_TTL_MS = 30_000
let cachedProxy: { value: string | null; expiresAt: number } | null = null

function normalizeProxyUrl(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return null

  // Handle Windows multi-protocol format: "http=127.0.0.1:7890;https=127.0.0.1:7890"
  if (trimmed.includes('=')) {
    const entries = trimmed.split(';').map((s) => s.trim()).filter(Boolean)
    const httpsEntry = entries.find((e) => /^https=/i.test(e))
    const httpEntry = entries.find((e) => /^http=/i.test(e))
    const socksEntry = entries.find((e) => /^socks=/i.test(e))
    const chosen = httpsEntry || httpEntry || socksEntry
    if (!chosen) return null
    const [proto, host] = chosen.split('=', 2)
    if (!host?.trim()) return null
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(host.trim())) return host.trim()
    const scheme = /^socks/i.test(proto) ? 'socks5' : 'http'
    return `${scheme}://${host.trim()}`
  }

  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)) return trimmed
  return `http://${trimmed}`
}

/**
 * Detects an active system HTTP(S) proxy URL.
 * Priority: existing env vars -> Windows HKCU Internet Settings registry (ProxyEnable=1 + ProxyServer).
 */
export function detectSystemProxyUrl(env: NodeJS.ProcessEnv = process.env): string | null {
  const fromEnv =
    env.HTTPS_PROXY ||
    env.https_proxy ||
    env.HTTP_PROXY ||
    env.http_proxy ||
    env.ALL_PROXY ||
    env.all_proxy
  if (fromEnv?.trim()) {
    return normalizeProxyUrl(fromEnv)
  }

  if (process.platform !== 'win32') return null

  const now = Date.now()
  if (cachedProxy && cachedProxy.expiresAt > now) {
    return cachedProxy.value
  }

  let detected: string | null = null
  try {
    const out = execFileSync(
      'reg.exe',
      [
        'query',
        'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings',
        '/v',
        'ProxyEnable'
      ],
      { encoding: 'utf8', timeout: 1500, windowsHide: true }
    )
    if (/0x1\b/i.test(out)) {
      const serverOut = execFileSync(
        'reg.exe',
        [
          'query',
          'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings',
          '/v',
          'ProxyServer'
        ],
        { encoding: 'utf8', timeout: 1500, windowsHide: true }
      )
      const match = serverOut.match(/ProxyServer\s+REG_SZ\s+(.+)/i)
      if (match?.[1]) {
        detected = normalizeProxyUrl(match[1])
      }
    }
  } catch {
    detected = null
  }

  cachedProxy = { value: detected, expiresAt: now + PROXY_CACHE_TTL_MS }
  return detected
}

/**
 * Injects detected Windows system proxy into child-process env when HTTP(S)_PROXY is not already set,
 * so Rust/Node CLI children (codex-acp, agy) seamlessly use Clash/VPN system proxies.
 */
export function injectSystemProxyEnv(targetEnv: Record<string, string>): string | null {
  const hasExplicit = Boolean(
    targetEnv.HTTPS_PROXY ||
      targetEnv.https_proxy ||
      targetEnv.HTTP_PROXY ||
      targetEnv.http_proxy ||
      targetEnv.ALL_PROXY ||
      targetEnv.all_proxy
  )
  if (hasExplicit) return null

  const proxyUrl = detectSystemProxyUrl(targetEnv)
  if (!proxyUrl) return null

  targetEnv.HTTP_PROXY = proxyUrl
  targetEnv.HTTPS_PROXY = proxyUrl
  targetEnv.http_proxy = proxyUrl
  targetEnv.https_proxy = proxyUrl
  if (!targetEnv.NO_PROXY && !targetEnv.no_proxy) {
    targetEnv.NO_PROXY = '127.0.0.1,localhost,::1'
    targetEnv.no_proxy = '127.0.0.1,localhost,::1'
  }
  return proxyUrl
}
