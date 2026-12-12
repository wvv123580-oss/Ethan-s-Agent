import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { ProviderConfig } from '../../shared/types/provider'
import type {
  AntigravityCliQuotaPool,
  AntigravityCliQuotaSnapshot,
  AntigravityCliQuotaWindow,
  AntigravityPoolUsage,
  AntigravityPoolWindow,
  CodexCliQuotaSnapshot,
  ProviderQuotaInfo,
  QuotaSnapshot,
  UsageRecord
} from '../../shared/types/usage'
import type { AntigravityAcpManager } from '../acp/client'
import { resolveAcpSpawnSpec } from '../acp/discovery'
import type { SecretVault } from '../storage/secret-vault'
import type { AppStore } from '../storage/store'

const FIVE_HOURS_MS = 5 * 60 * 60 * 1000
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000
const REMOTE_CACHE_TTL_MS = 5 * 60 * 1000
const CLI_QUOTA_CACHE_TTL_MS = 60 * 1000
const ANSI_ESCAPE_RE = /\x1b\[[0-9;]*[a-zA-Z]/g

export function parseAgyUsageOutput(raw: string): AntigravityCliQuotaPool[] {
  const cleaned = raw.replace(ANSI_ESCAPE_RE, '')
  const poolMap = new Map<string, AntigravityCliQuotaPool>()

  for (const rawLine of cleaned.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue

    // Primary format: tab-separated
    // e.g. "Gemini Models\tWeekly Limit Remaining\t46%\t2026-12-08T09:14:27Z"
    let cols = line.split('\t').map((s) => s.trim()).filter(Boolean)
    if (cols.length < 3) {
      // Fallback: 2+ spaces separated
      cols = line.split(/\s{2,}/).map((s) => s.trim()).filter(Boolean)
    }
    if (cols.length < 3) continue

    const groupName = cols[0]
    const label = cols[1].toLowerCase()
    const pctMatch = cols[2].match(/(\d+(?:\.\d+)?)\s*%/)
    if (!pctMatch) continue

    const remainingPercent = Math.max(0, Math.min(100, Math.round(Number(pctMatch[1]))))
    const rawReset = cols[3]?.trim()
    const resetAt =
      rawReset && !rawReset.startsWith('1970-01-01') && !Number.isNaN(Date.parse(rawReset))
        ? rawReset
        : undefined

    const key = groupName.toLowerCase()
    const pool = poolMap.get(key) ?? { groupName }
    if (label.includes('five hour') || label.includes('5 hour') || label.includes('5h')) {
      pool.fiveHour = { remainingPercent, resetAt }
    } else if (label.includes('week') || label.includes('7 day') || label.includes('7d')) {
      pool.weekly = { remainingPercent, resetAt }
    }
    poolMap.set(key, pool)
  }

  return [...poolMap.values()].filter((p) => Boolean(p.fiveHour || p.weekly))
}

function parseCodexRateWindow(
  raw: unknown,
  now: number
): { window: AntigravityCliQuotaWindow; limitWindowSec: number } | null {
  if (!raw || typeof raw !== 'object') return null
  const obj = raw as Record<string, unknown>
  const usedRaw = obj.used_percent
  if (typeof usedRaw !== 'number' || !Number.isFinite(usedRaw)) return null
  const remainingPercent = Math.max(0, Math.min(100, Math.round(100 - usedRaw)))

  let resetAt: string | undefined
  if (typeof obj.reset_at === 'number' && Number.isFinite(obj.reset_at) && obj.reset_at > 0) {
    const ms = obj.reset_at > 1e12 ? obj.reset_at : obj.reset_at * 1000
    resetAt = new Date(ms).toISOString()
  } else if (
    typeof obj.reset_after_seconds === 'number' &&
    Number.isFinite(obj.reset_after_seconds) &&
    obj.reset_after_seconds > 0
  ) {
    resetAt = new Date(now + obj.reset_after_seconds * 1000).toISOString()
  }

  const limitWindowSec =
    typeof obj.limit_window_seconds === 'number' && Number.isFinite(obj.limit_window_seconds)
      ? obj.limit_window_seconds
      : 0

  return {
    window: { remainingPercent, resetAt },
    limitWindowSec
  }
}

export function parseCodexWhamUsage(
  data: Record<string, unknown>,
  now = Date.now()
): Omit<CodexCliQuotaSnapshot, 'status' | 'fetchedAt'> | null {
  const rateLimit =
    data.rate_limit && typeof data.rate_limit === 'object'
      ? (data.rate_limit as Record<string, unknown>)
      : null
  if (!rateLimit) return null

  const primary = parseCodexRateWindow(rateLimit.primary_window, now)
  const secondary = parseCodexRateWindow(rateLimit.secondary_window, now)
  if (!primary && !secondary) return null

  let fiveHour: AntigravityCliQuotaWindow | undefined
  let weekly: AntigravityCliQuotaWindow | undefined

  const assign = (
    parsed: { window: AntigravityCliQuotaWindow; limitWindowSec: number } | null,
    fallbackSlot: 'fiveHour' | 'weekly'
  ): void => {
    if (!parsed) return
    if (parsed.limitWindowSec > 0 && parsed.limitWindowSec <= 24 * 3600) {
      fiveHour = parsed.window
    } else if (parsed.limitWindowSec > 24 * 3600) {
      weekly = parsed.window
    } else if (fallbackSlot === 'fiveHour' && !fiveHour) {
      fiveHour = parsed.window
    } else if (!weekly) {
      weekly = parsed.window
    }
  }

  assign(primary, 'fiveHour')
  assign(secondary, 'weekly')

  return {
    planType: typeof data.plan_type === 'string' && data.plan_type.trim() ? data.plan_type.trim() : undefined,
    limitReached: Boolean(rateLimit.limit_reached),
    fiveHour,
    weekly
  }
}

export function readCodexAuthToken(
  codexHome?: string
): { accessToken: string; accountId?: string } | null {
  const baseDir = codexHome || process.env.CODEX_HOME || path.join(os.homedir(), '.codex')
  const authPath = path.join(baseDir, 'auth.json')
  try {
    if (!fs.existsSync(authPath)) return null
    const raw = fs.readFileSync(authPath, 'utf8')
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const tokens =
      parsed.tokens && typeof parsed.tokens === 'object'
        ? (parsed.tokens as Record<string, unknown>)
        : null
    const accessToken = typeof tokens?.access_token === 'string' ? tokens.access_token.trim() : ''
    if (!accessToken) return null
    const accountId =
      typeof tokens?.account_id === 'string' && tokens.account_id.trim()
        ? tokens.account_id.trim()
        : undefined
    return { accessToken, accountId }
  } catch {
    return null
  }
}

function runAgyUsageProbe(binary: string, timeoutMs = 14000): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    let settled = false
    const done = (res: { ok: boolean; stdout: string; stderr: string }): void => {
      if (settled) return
      settled = true
      resolve(res)
    }

    try {
      const spec = resolveAcpSpawnSpec(binary, ['-p', '/usage', '--print-timeout', '10s'])
      const child = spawn(spec.file, spec.args, {
        shell: spec.shell,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe']
      })

      let stdout = ''
      let stderr = ''
      const timer = setTimeout(() => {
        try {
          child.kill()
        } catch {
          // ignore
        }
        done({ ok: false, stdout, stderr: stderr || '查询 /usage 超时' })
      }, timeoutMs)

      child.stdout.on('data', (d: Buffer) => {
        stdout += d.toString('utf8')
      })
      child.stderr.on('data', (d: Buffer) => {
        stderr += d.toString('utf8')
      })
      child.on('error', (err) => {
        clearTimeout(timer)
        done({ ok: false, stdout, stderr: err.message })
      })
      child.on('close', (code) => {
        clearTimeout(timer)
        done({ ok: code === 0, stdout, stderr })
      })
    } catch (err) {
      done({ ok: false, stdout: '', stderr: err instanceof Error ? err.message : String(err) })
    }
  })
}

interface CachedRemoteBalance {
  info: Omit<
    ProviderQuotaInfo,
    'localFiveHourTokens' | 'localWeeklyTokens' | 'localFiveHourTurns' | 'localWeeklyTurns'
  >
  expiresAt: number
}

function makeEmptyWindow(windowHours: number): AntigravityPoolWindow {
  return { turns: 0, tokens: 0, windowHours }
}

function makeEmptyPool(): AntigravityPoolUsage {
  return {
    fiveHour: makeEmptyWindow(5),
    weekly: makeEmptyWindow(168)
  }
}

export function classifyAntigravityFamily(modelId: string): 'gemini' | 'claude' | 'other' {
  const lower = (modelId || '').toLowerCase()
  if (lower.includes('claude') || lower.includes('opus') || lower.includes('sonnet') || lower.includes('haiku')) {
    return 'claude'
  }
  if (lower.includes('gemini') || lower.includes('orchestrator')) {
    return 'gemini'
  }
  return 'other'
}

function addRecordToWindow(win: AntigravityPoolWindow, rec: UsageRecord): void {
  win.turns += 1
  win.tokens += rec.totalTokens
  if (!win.oldestInWindowAt || rec.timestamp < win.oldestInWindowAt) {
    win.oldestInWindowAt = rec.timestamp
  }
}

async function getRuntimeFetch(): Promise<typeof fetch> {
  // Prefer Electron's Chromium network stack (electron.net.fetch) in the desktop app
  // so Windows system proxies / PAC scripts / VPNs work automatically for quota & balance APIs.
  if (process.versions?.electron) {
    try {
      const electron = await import('electron')
      if (electron.net && typeof electron.net.fetch === 'function') {
        return electron.net.fetch.bind(electron.net) as unknown as typeof fetch
      }
    } catch {
      // Fallback to global fetch outside Electron runtime
    }
  }
  return fetch
}

async function fetchJsonWithTimeout(
  url: string,
  headers: Record<string, string>,
  timeoutMs = 6000
): Promise<{ ok: boolean; status: number; data: Record<string, unknown> | null }> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const runtimeFetch = await getRuntimeFetch()
    const res = await runtimeFetch(url, {
      method: 'GET',
      headers,
      signal: controller.signal
    })
    let data: Record<string, unknown> | null = null
    try {
      data = (await res.json()) as Record<string, unknown>
    } catch {
      data = null
    }
    return { ok: res.ok, status: res.status, data }
  } catch {
    return { ok: false, status: 0, data: null }
  } finally {
    clearTimeout(timer)
  }
}

type RemoteVendorKind = 'deepseek' | 'openrouter' | 'moonshot' | 'siliconflow' | 'unsupported'

export function detectBalanceVendor(provider: ProviderConfig): RemoteVendorKind {
  const id = provider.id.toLowerCase()
  const url = (provider.baseUrl || '').toLowerCase()
  if (id === 'deepseek' || url.includes('api.deepseek.com')) return 'deepseek'
  if (id === 'openrouter' || url.includes('openrouter.ai')) return 'openrouter'
  if (url.includes('api.moonshot.cn') || url.includes('api.moonshot.ai')) return 'moonshot'
  if (url.includes('api.siliconflow.cn') || url.includes('api.siliconflow.com')) return 'siliconflow'
  return 'unsupported'
}

function formatMoney(currency: string | undefined, amount: number): string {
  const sym = currency === 'CNY' ? '¥' : '$'
  return `${sym}${amount.toFixed(2)}`
}

export class QuotaService {
  private remoteCache = new Map<string, CachedRemoteBalance>()
  private cliQuotaCache: { snapshot: AntigravityCliQuotaSnapshot; expiresAt: number } | null = null
  private cliQuotaInFlight: Promise<AntigravityCliQuotaSnapshot> | null = null
  private codexQuotaCache: { snapshot: CodexCliQuotaSnapshot; expiresAt: number } | null = null
  private codexQuotaInFlight: Promise<CodexCliQuotaSnapshot> | null = null

  constructor(
    private store: AppStore,
    private vault: SecretVault,
    private acpManager: AntigravityAcpManager,
    private codexAcpManager?: AntigravityAcpManager
  ) {}

  private async fetchCodexCliQuota(
    forceRefresh: boolean,
    now: number
  ): Promise<CodexCliQuotaSnapshot> {
    if (!forceRefresh && this.codexQuotaCache && this.codexQuotaCache.expiresAt > now) {
      return this.codexQuotaCache.snapshot
    }
    if (this.codexQuotaInFlight) {
      return this.codexQuotaInFlight
    }

    const run = async (): Promise<CodexCliQuotaSnapshot> => {
      const auth = readCodexAuthToken()
      if (!auth) {
        return {
          status: 'unavailable',
          fetchedAt: Date.now(),
          error: '未检测到本机 Codex 登录凭证（~/.codex/auth.json）'
        }
      }

      const headers: Record<string, string> = {
        Authorization: `Bearer ${auth.accessToken}`,
        Accept: 'application/json',
        'User-Agent': 'codex-cli'
      }
      if (auth.accountId) {
        headers['ChatGPT-Account-Id'] = auth.accountId
      }

      const res = await fetchJsonWithTimeout('https://chatgpt.com/backend-api/wham/usage', headers, 8000)
      if (res.ok && res.data) {
        const parsed = parseCodexWhamUsage(res.data, Date.now())
        if (parsed) {
          const snap: CodexCliQuotaSnapshot = {
            status: 'ok',
            ...parsed,
            fetchedAt: Date.now()
          }
          this.codexQuotaCache = { snapshot: snap, expiresAt: Date.now() + CLI_QUOTA_CACHE_TTL_MS }
          return snap
        }
      }

      const errorMsg =
        res.status === 401 || res.status === 403
          ? 'Codex 登录凭证已过期，请先在终端重新登录 codex'
          : `Codex 额度查询失败（HTTP ${res.status || '网络异常'}）`

      return {
        status: 'error',
        fetchedAt: Date.now(),
        error: errorMsg
      }
    }

    this.codexQuotaInFlight = run().finally(() => {
      this.codexQuotaInFlight = null
    })
    return this.codexQuotaInFlight
  }

  private async fetchAntigravityCliQuota(
    forceRefresh: boolean,
    now: number
  ): Promise<AntigravityCliQuotaSnapshot> {
    if (!forceRefresh && this.cliQuotaCache && this.cliQuotaCache.expiresAt > now) {
      return this.cliQuotaCache.snapshot
    }
    if (this.cliQuotaInFlight) {
      return this.cliQuotaInFlight
    }

    const run = async (): Promise<AntigravityCliQuotaSnapshot> => {
      const acpState = this.acpManager.getState()
      const agyBin = acpState.discovery?.resolvedAcpCommand || acpState.command || 'agy'
      if (!acpState.cliDetected && !acpState.discovery?.resolvedAcpCommand) {
        return {
          status: 'unavailable',
          pools: [],
          fetchedAt: Date.now(),
          error: '未检测到 agy CLI，暂无法自动查询官方额度'
        }
      }

      const res = await runAgyUsageProbe(agyBin)
      const pools = parseAgyUsageOutput(res.stdout)
      if (pools.length > 0) {
        const gemini = pools.find((p) => p.groupName.toLowerCase().includes('gemini'))
        const claude = pools.find(
          (p) => p.groupName.toLowerCase().includes('claude') || p.groupName.toLowerCase().includes('gpt')
        )
        const snap: AntigravityCliQuotaSnapshot = {
          status: 'ok',
          gemini,
          claude,
          pools,
          fetchedAt: Date.now()
        }
        this.cliQuotaCache = { snapshot: snap, expiresAt: Date.now() + CLI_QUOTA_CACHE_TTL_MS }
        return snap
      }

      return {
        status: 'error',
        pools: [],
        fetchedAt: Date.now(),
        error: res.stderr.trim() || '未从 agy /usage 解析到有效额度数据'
      }
    }

    this.cliQuotaInFlight = run().finally(() => {
      this.cliQuotaInFlight = null
    })
    return this.cliQuotaInFlight
  }

  async getQuotaSnapshot(forceRefresh = false): Promise<QuotaSnapshot> {
    const now = Date.now()
    const weeklyCutoff = now - SEVEN_DAYS_MS
    const fiveHourCutoff = now - FIVE_HOURS_MS

    const records = this.store.listUsageRecords(weeklyCutoff)
    const gemini = makeEmptyPool()
    const claude = makeEmptyPool()
    const other = makeEmptyPool()
    const codexPool = makeEmptyPool()

    const localByProvider = new Map<
      string,
      { fiveHourTokens: number; weeklyTokens: number; fiveHourTurns: number; weeklyTurns: number }
    >()

    for (const r of records) {
      if (r.engineType === 'antigravity-acp') {
        const fam = classifyAntigravityFamily(r.modelId)
        const pool = fam === 'gemini' ? gemini : fam === 'claude' ? claude : other
        addRecordToWindow(pool.weekly, r)
        if (r.timestamp >= fiveHourCutoff) {
          addRecordToWindow(pool.fiveHour, r)
        }
      } else if (r.engineType === 'codex-acp') {
        addRecordToWindow(codexPool.weekly, r)
        if (r.timestamp >= fiveHourCutoff) {
          addRecordToWindow(codexPool.fiveHour, r)
        }
      } else {
        const bucket = localByProvider.get(r.providerId) ?? {
          fiveHourTokens: 0,
          weeklyTokens: 0,
          fiveHourTurns: 0,
          weeklyTurns: 0
        }
        bucket.weeklyTokens += r.totalTokens
        bucket.weeklyTurns += 1
        if (r.timestamp >= fiveHourCutoff) {
          bucket.fiveHourTokens += r.totalTokens
          bucket.fiveHourTurns += 1
        }
        localByProvider.set(r.providerId, bucket)
      }
    }

    const acpState = this.acpManager.getState()
    const providers = this.store.listProviders().filter((p) => p.enabled)

    const [cliQuota, codexCliQuota, providerInfos] = await Promise.all([
      this.fetchAntigravityCliQuota(forceRefresh, now),
      this.fetchCodexCliQuota(forceRefresh, now),
      Promise.all(
        providers.map(async (p): Promise<ProviderQuotaInfo> => {
          const local = localByProvider.get(p.id) ?? {
            fiveHourTokens: 0,
            weeklyTokens: 0,
            fiveHourTurns: 0,
            weeklyTurns: 0
          }
          const remote = await this.fetchProviderRemoteBalance(p, forceRefresh, now)
          return {
            ...remote,
            localFiveHourTokens: local.fiveHourTokens,
            localWeeklyTokens: local.weeklyTokens,
            localFiveHourTurns: local.fiveHourTurns,
            localWeeklyTurns: local.weeklyTurns
          }
        })
      )
    ])

    const codexState = this.codexAcpManager?.getState()

    return {
      antigravity: {
        protocolSupportsAccountQuota: cliQuota.status === 'ok',
        cliQuota,
        contextUsage: acpState.contextUsage,
        gemini,
        claude,
        other,
        lastRateLimitedAt:
          acpState.error?.status === 'RESOURCE_EXHAUSTED' ? acpState.error.timestamp : undefined
      },
      codex: {
        protocolSupportsAccountQuota: codexCliQuota.status === 'ok',
        cliQuota: codexCliQuota,
        contextUsage: codexState?.contextUsage,
        fiveHour: codexPool.fiveHour,
        weekly: codexPool.weekly,
        lastRateLimitedAt:
          codexState?.error?.status === 'RESOURCE_EXHAUSTED'
            ? codexState.error.timestamp
            : undefined
      },
      providers: providerInfos,
      updatedAt: now
    }
  }

  private async fetchProviderRemoteBalance(
    provider: ProviderConfig,
    forceRefresh: boolean,
    now: number
  ): Promise<
    Omit<
      ProviderQuotaInfo,
      'localFiveHourTokens' | 'localWeeklyTokens' | 'localFiveHourTurns' | 'localWeeklyTurns'
    >
  > {
    const vendor = detectBalanceVendor(provider)
    const baseMeta = {
      providerId: provider.id,
      providerName: provider.name,
      protocol: provider.protocol,
      fetchedAt: now
    }

    if (vendor === 'unsupported') {
      return {
        ...baseMeta,
        status: 'unsupported',
        detailText: '该服务商 API 未开放余额查询，以下展示本机统计用量'
      }
    }

    const apiKey = this.vault.getSecret(`provider:${provider.id}`)?.trim()
    if (!apiKey) {
      return {
        ...baseMeta,
        status: 'no_key',
        detailText: '尚未配置 API 密钥'
      }
    }

    const cached = this.remoteCache.get(provider.id)
    if (!forceRefresh && cached && cached.expiresAt > now) {
      return cached.info
    }

    const authHeaders = {
      Authorization: `Bearer ${apiKey}`,
      Accept: 'application/json'
    }

    let result: Omit<
      ProviderQuotaInfo,
      'localFiveHourTokens' | 'localWeeklyTokens' | 'localFiveHourTurns' | 'localWeeklyTurns'
    >

    if (vendor === 'deepseek') {
      const base = (provider.baseUrl || 'https://api.deepseek.com').replace(/\/v1\/?$/, '').replace(/\/$/, '')
      const res = await fetchJsonWithTimeout(`${base}/user/balance`, authHeaders)
      if (res.ok && res.data && Array.isArray(res.data.balance_infos)) {
        const infos = res.data.balance_infos as Array<Record<string, unknown>>
        const primary = infos.find((i) => i.currency === 'CNY') ?? infos[0]
        const currency = typeof primary?.currency === 'string' ? primary.currency : 'CNY'
        const total = Number(primary?.total_balance ?? 0)
        const granted = Number(primary?.granted_balance ?? 0)
        const toppedUp = Number(primary?.topped_up_balance ?? 0)
        result = {
          ...baseMeta,
          status: 'ok',
          currency,
          availableBalance: total,
          detailText: `可用 ${formatMoney(currency, total)}（充值 ${formatMoney(currency, toppedUp)} / 赠送 ${formatMoney(currency, granted)}）`
        }
      } else {
        result = {
          ...baseMeta,
          status: 'error',
          detailText: `余额查询失败（HTTP ${res.status || '网络异常'}）`
        }
      }
    } else if (vendor === 'openrouter') {
      const res = await fetchJsonWithTimeout('https://openrouter.ai/api/v1/credits', authHeaders)
      const dataObj =
        res.data && typeof res.data.data === 'object' && res.data.data
          ? (res.data.data as Record<string, unknown>)
          : null
      if (res.ok && dataObj) {
        const totalCredits = Number(dataObj.total_credits ?? 0)
        const totalUsage = Number(dataObj.total_usage ?? 0)
        const remaining = Math.max(0, totalCredits - totalUsage)
        result = {
          ...baseMeta,
          status: 'ok',
          currency: 'USD',
          totalLimit: totalCredits,
          usedAmount: totalUsage,
          availableBalance: remaining,
          detailText: `剩余 $${remaining.toFixed(2)}（已用 $${totalUsage.toFixed(2)} / 总额 $${totalCredits.toFixed(2)}）`
        }
      } else {
        result = {
          ...baseMeta,
          status: 'error',
          detailText: `OpenRouter 余额查询失败（HTTP ${res.status || '网络异常'}）`
        }
      }
    } else if (vendor === 'moonshot') {
      const base = (provider.baseUrl || 'https://api.moonshot.cn/v1').replace(/\/$/, '')
      const res = await fetchJsonWithTimeout(`${base}/users/me/balance`, authHeaders)
      const dataObj =
        res.data && typeof res.data.data === 'object' && res.data.data
          ? (res.data.data as Record<string, unknown>)
          : null
      if (res.ok && dataObj) {
        const avail = Number(dataObj.available_balance ?? 0)
        const cash = Number(dataObj.cash_balance ?? 0)
        const voucher = Number(dataObj.voucher_balance ?? 0)
        result = {
          ...baseMeta,
          status: 'ok',
          currency: 'CNY',
          availableBalance: avail,
          detailText: `可用 ¥${avail.toFixed(2)}（现金 ¥${cash.toFixed(2)} / 代金券 ¥${voucher.toFixed(2)}）`
        }
      } else {
        result = {
          ...baseMeta,
          status: 'error',
          detailText: `Moonshot 余额查询失败（HTTP ${res.status || '网络异常'}）`
        }
      }
    } else {
      // siliconflow
      const base = (provider.baseUrl || 'https://api.siliconflow.cn/v1').replace(/\/$/, '')
      const res = await fetchJsonWithTimeout(`${base}/user/info`, authHeaders)
      const dataObj =
        res.data && typeof res.data.data === 'object' && res.data.data
          ? (res.data.data as Record<string, unknown>)
          : null
      if (res.ok && dataObj) {
        const total = Number(dataObj.totalBalance ?? dataObj.balance ?? 0)
        const charge = Number(dataObj.chargeBalance ?? 0)
        result = {
          ...baseMeta,
          status: 'ok',
          currency: 'CNY',
          availableBalance: total,
          detailText: `总余额 ¥${total.toFixed(2)}（充值 ¥${charge.toFixed(2)}）`
        }
      } else {
        result = {
          ...baseMeta,
          status: 'error',
          detailText: `硅基流动余额查询失败（HTTP ${res.status || '网络异常'}）`
        }
      }
    }

    if (result.status === 'ok') {
      this.remoteCache.set(provider.id, { info: result, expiresAt: now + REMOTE_CACHE_TTL_MS })
    }
    return result
  }
}
