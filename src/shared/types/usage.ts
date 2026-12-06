import type { SessionEngineType } from './acp'

export interface UsageRecord {
  id: string
  sessionId: string
  sessionTitle: string
  engineType: SessionEngineType
  providerId: string
  modelId: string
  inputTokens: number
  outputTokens: number
  totalTokens: number
  estimated: boolean
  timestamp: number
}

export interface DailyUsagePoint {
  date: string
  inputTokens: number
  outputTokens: number
  totalTokens: number
  turns: number
}

export interface ModelUsageSummary {
  modelId: string
  providerId: string
  engineType: SessionEngineType
  inputTokens: number
  outputTokens: number
  totalTokens: number
  turns: number
}

export interface SessionUsageSummary {
  sessionId: string
  sessionTitle: string
  totalTokens: number
  turns: number
  lastUsedAt: number
}

export interface UsageAnalytics {
  days: number
  totalInputTokens: number
  totalOutputTokens: number
  totalTokens: number
  totalTurns: number
  estimatedTurns: number
  daily: DailyUsagePoint[]
  byModel: ModelUsageSummary[]
  topSessions: SessionUsageSummary[]
}

export interface AntigravityPoolWindow {
  turns: number
  tokens: number
  windowHours: number
  oldestInWindowAt?: number
}

export interface AntigravityPoolUsage {
  fiveHour: AntigravityPoolWindow
  weekly: AntigravityPoolWindow
}

export interface AntigravityCliQuotaWindow {
  remainingPercent: number
  resetAt?: string
}

export interface AntigravityCliQuotaPool {
  groupName: string
  fiveHour?: AntigravityCliQuotaWindow
  weekly?: AntigravityCliQuotaWindow
}

export interface AntigravityCliQuotaSnapshot {
  status: 'ok' | 'unavailable' | 'error'
  gemini?: AntigravityCliQuotaPool
  claude?: AntigravityCliQuotaPool
  pools: AntigravityCliQuotaPool[]
  fetchedAt: number
  error?: string
}

export interface AntigravityQuotaSummary {
  protocolSupportsAccountQuota: boolean
  cliQuota?: AntigravityCliQuotaSnapshot
  contextUsage?: {
    used: number
    size: number
    updatedAt: number
  }
  gemini: AntigravityPoolUsage
  claude: AntigravityPoolUsage
  other: AntigravityPoolUsage
  lastRateLimitedAt?: number
}

export interface ProviderQuotaInfo {
  providerId: string
  providerName: string
  protocol: string
  status: 'ok' | 'unsupported' | 'no_key' | 'error'
  currency?: string
  availableBalance?: number
  usedAmount?: number
  totalLimit?: number
  detailText: string
  localFiveHourTokens: number
  localWeeklyTokens: number
  localFiveHourTurns: number
  localWeeklyTurns: number
  fetchedAt: number
}

export interface CodexCliQuotaSnapshot {
  status: 'ok' | 'unavailable' | 'error'
  planType?: string
  limitReached?: boolean
  fiveHour?: AntigravityCliQuotaWindow
  weekly?: AntigravityCliQuotaWindow
  fetchedAt: number
  error?: string
}

export interface CodexQuotaSummary {
  protocolSupportsAccountQuota: boolean
  cliQuota?: CodexCliQuotaSnapshot
  contextUsage?: {
    used: number
    size: number
    updatedAt: number
  }
  fiveHour: AntigravityPoolWindow
  weekly: AntigravityPoolWindow
  lastRateLimitedAt?: number
}

export interface QuotaSnapshot {
  antigravity: AntigravityQuotaSummary
  codex?: CodexQuotaSummary
  providers: ProviderQuotaInfo[]
  updatedAt: number
}
