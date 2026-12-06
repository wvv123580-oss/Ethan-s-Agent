import type { ThinkingLevel } from '../../shared/types/acp'
import type {
  ModelCapabilities,
  ProviderProtocol,
  ThinkingProfile
} from '../../shared/types/provider'

export interface ThinkingDetectionResult {
  thinking: boolean
  thinkingProfile: ThinkingProfile
  thinkingAutoDetected: boolean
}

export interface RawModelMetadata {
  supportedParameters?: string[]
  supportsThinking?: boolean
  displayName?: string
  description?: string
}

export function defaultProfileForProtocol(protocol: ProviderProtocol): ThinkingProfile {
  if (protocol === 'anthropic') return 'anthropic-budget'
  if (protocol === 'gemini') return 'gemini-level'
  return 'openai-effort'
}

/**
 * Auto-detects whether a dynamically fetched or manually entered model supports
 * thinking / reasoning intensity control, and which native wire parameter profile it uses.
 */
export function detectThinkingSupport(
  protocol: ProviderProtocol,
  modelId: string,
  meta?: RawModelMetadata
): ThinkingDetectionResult {
  const lower = modelId.trim().toLowerCase()
  const params = (meta?.supportedParameters ?? []).map((p) => p.toLowerCase())

  // 1. Explicit upstream API metadata takes highest priority
  if (meta?.supportsThinking === true) {
    return {
      thinking: true,
      thinkingProfile: defaultProfileForProtocol(protocol),
      thinkingAutoDetected: true
    }
  }
  if (
    params.includes('reasoning_effort') ||
    params.includes('reasoning') ||
    params.includes('include_reasoning')
  ) {
    return {
      thinking: true,
      thinkingProfile: protocol === 'openai-compatible' ? 'openai-effort' : defaultProfileForProtocol(protocol),
      thinkingAutoDetected: true
    }
  }

  // 2. Protocol & model-family heuristic detection
  if (protocol === 'anthropic' || lower.includes('claude')) {
    const isThinkingClaude =
      /claude[-_.]?(3[-_.]?7|4|sonnet[-_.]?4|opus[-_.]?4|haiku[-_.]?4)/.test(lower) ||
      lower.includes('thinking')
    return {
      thinking: isThinkingClaude,
      thinkingProfile: isThinkingClaude ? 'anthropic-budget' : 'none',
      thinkingAutoDetected: true
    }
  }

  if (protocol === 'gemini' || lower.includes('gemini')) {
    const isThinkingGemini =
      /gemini[-_.]?(2\.5|3|4)/.test(lower) ||
      lower.includes('thinking') ||
      lower.includes('flash-thinking')
    return {
      thinking: isThinkingGemini,
      thinkingProfile: isThinkingGemini ? 'gemini-level' : 'none',
      thinkingAutoDetected: true
    }
  }

  // OpenAI-compatible reasoning models
  if (
    /(^|\/)(o1|o3|o4)([-_.]|$)/.test(lower) ||
    /(^|\/)gpt-5/.test(lower) ||
    lower.includes('codex')
  ) {
    return {
      thinking: true,
      thinkingProfile: 'openai-effort',
      thinkingAutoDetected: true
    }
  }

  if (
    lower.includes('deepseek-r1') ||
    lower.includes('reasoner') ||
    lower.includes('qwq') ||
    lower.includes('qwen3') ||
    lower.includes('thinking') ||
    lower.includes('kimi-k2-thinking')
  ) {
    return {
      thinking: true,
      thinkingProfile: 'deepseek-reasoning',
      thinkingAutoDetected: true
    }
  }

  return {
    thinking: false,
    thinkingProfile: 'none',
    thinkingAutoDetected: true
  }
}

export interface EffectiveThinkingConfig {
  enabled: boolean
  profile: ThinkingProfile
  normalizedLevel: 'off' | 'low' | 'medium' | 'high' | 'max'
  openaiReasoningEffort?: 'low' | 'medium' | 'high'
  anthropicBudgetTokens?: number
  geminiThinkingBudget?: number
}

export function resolveEffectiveThinking(
  protocol: ProviderProtocol,
  capabilities: ModelCapabilities,
  requestedLevel?: ThinkingLevel
): EffectiveThinkingConfig {
  const override = capabilities.thinkingOverride ?? 'auto'
  const baseSupported =
    override === 'force_off' ? false : override === 'force_on' ? true : Boolean(capabilities.thinking)

  const profile: ThinkingProfile =
    capabilities.thinkingProfile && capabilities.thinkingProfile !== 'none'
      ? capabilities.thinkingProfile
      : baseSupported
        ? defaultProfileForProtocol(protocol)
        : 'none'

  if (!baseSupported || requestedLevel === 'off') {
    return {
      enabled: false,
      profile,
      normalizedLevel: 'off',
      geminiThinkingBudget: protocol === 'gemini' && baseSupported ? 0 : undefined
    }
  }

  const raw = (requestedLevel || 'auto').toLowerCase()
  const normalizedLevel: 'low' | 'medium' | 'high' | 'max' =
    raw === 'low' || raw === 'minimal'
      ? 'low'
      : raw === 'high'
        ? 'high'
        : raw === 'max' || raw === 'xhigh'
          ? 'max'
          : 'medium'

  if (profile === 'openai-effort') {
    const effort: 'low' | 'medium' | 'high' =
      normalizedLevel === 'low' ? 'low' : normalizedLevel === 'medium' ? 'medium' : 'high'
    return {
      enabled: true,
      profile,
      normalizedLevel,
      openaiReasoningEffort: raw === 'auto' ? undefined : effort
    }
  }

  if (profile === 'anthropic-budget') {
    const budgetMap = { low: 2048, medium: 6144, high: 12288, max: 24576 }
    return {
      enabled: true,
      profile,
      normalizedLevel,
      anthropicBudgetTokens: budgetMap[normalizedLevel]
    }
  }

  if (profile === 'gemini-level') {
    const budgetMap = { low: 1024, medium: 4096, high: 12288, max: 24576 }
    return {
      enabled: true,
      profile,
      normalizedLevel,
      geminiThinkingBudget: raw === 'auto' ? undefined : budgetMap[normalizedLevel]
    }
  }

  return {
    enabled: true,
    profile,
    normalizedLevel
  }
}
