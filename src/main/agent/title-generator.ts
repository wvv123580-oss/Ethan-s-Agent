import type { AgentStreamEvent } from '../../shared/types/agent'
import type { SessionDetail } from '../../shared/types/workspace'
import type { ProviderRegistry } from '../providers/registry'
import type { AppStore } from '../storage/store'

const FILLER_PREFIX_RE =
  /^(?:你好[，,。！!\s]*|请问[，,:\s]*|请帮我|帮我|帮忙|能不能|可以帮我|我想让你|我想|麻烦你?|再看看|顺便|还有就是|还有|现在|那个|就是|请|把)+/u

export function sanitizeGeneratedTitle(raw: string): string {
  const firstLine = raw
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .find(Boolean)
  if (!firstLine) return ''

  let clean = firstLine
    .replace(/^(?:标题|新标题|对话标题|title)\s*[:：-]\s*/i, '')
    .replace(/^["'“”‘’《》【】\[\]`*#\-•\d.\s]+/, '')
    .replace(/["'“”‘’《》【】\[\]`*。！!？?，,；;:\s]+$/, '')
    .replace(/\s+/g, ' ')
    .trim()

  if (clean.length > 24) {
    clean = clean.slice(0, 24).trim()
  }
  return clean
}

export function deriveSmartLocalTitle(userText: string, assistantText: string): string {
  const cleanUser = userText
    .replace(/\[使用技能:[^\]]+\]/g, '')
    .replace(/\[引用文件:[^\]]+\]/g, '')
    .replace(/<[^>]+>[\s\S]*?<\/[^>]+>/g, '')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\s+/g, ' ')
    .trim()

  // Strip conversational filler prefixes so the title highlights the concrete topic
  const stripped = cleanUser.replace(FILLER_PREFIX_RE, '').trim()
  const primaryClause = (stripped || cleanUser)
    .split(/[。！？!?\n；;，,]/)[0]
    ?.trim()

  if (primaryClause && primaryClause.length >= 4 && !/^\/\w+/.test(primaryClause)) {
    return sanitizeGeneratedTitle(primaryClause)
  }

  // Fallback to the first meaningful heading or sentence from the assistant reply
  const headingMatch = /^#{1,3}\s+(.+)$/m.exec(assistantText)
  if (headingMatch?.[1]) {
    const fromHeading = sanitizeGeneratedTitle(headingMatch[1])
    if (fromHeading.length >= 4) return fromHeading
  }

  const firstSentence = assistantText
    .replace(/```[\s\S]*?```/g, '')
    .replace(/[#*`>]/g, '')
    .split(/[。！？!?\n]/)[0]
    ?.trim()
  if (firstSentence && firstSentence.length >= 4) {
    return sanitizeGeneratedTitle(firstSentence)
  }

  return sanitizeGeneratedTitle(cleanUser)
}

export function extractExplicitRenameRequest(userText: string): string | null {
  const trimmed = userText.trim()
  if (!trimmed) return null
  const match =
    /(?:把|将)?(?:当前|这个|本)?(?:会话|对话)(?:标题)?(?:重命名|改名|修改|改为|命名为)(?:为|成|叫)?\s*[：:「「"“'《]?\s*([^\n"”'》」]{2,36})/u.exec(
      trimmed
    )
  if (!match?.[1]) return null
  const clean = sanitizeGeneratedTitle(match[1])
  return clean.length >= 2 ? clean : null
}

/**
 * Immediately updates the session title at the start of each turn (default behavior)
 * so the sidebar and header reflect the new topic right away without waiting for turn completion.
 * Returns { title, explicit } when applied.
 */
export function applyTurnStartTitle(params: {
  sessionId: string
  userText: string
  store: AppStore
  emitEvent: (event: AgentStreamEvent) => void
}): { title: string; explicit: boolean } | null {
  const { sessionId, userText, store, emitEvent } = params
  const session = store.getSession(sessionId)
  if (!session) return null

  const cleanUser = userText.trim()
  if (!cleanUser || /^\/[\w-]+$/.test(cleanUser)) return null

  const explicitTitle = extractExplicitRenameRequest(cleanUser)
  if (explicitTitle) {
    if (explicitTitle !== session.title) {
      store.updateSession(sessionId, { title: explicitTitle })
      emitEvent({ type: 'session_title_updated', sessionId, title: explicitTitle })
    }
    return { title: explicitTitle, explicit: true }
  }

  if (session.titleLockedByUser) return null

  const candidate = deriveSmartLocalTitle(cleanUser, '')
  if (!candidate || candidate.length < 2 || candidate === session.title) {
    return null
  }

  store.updateSession(sessionId, { title: candidate })
  emitEvent({ type: 'session_title_updated', sessionId, title: candidate })
  return { title: candidate, explicit: false }
}

export async function generateAndApplyTurnTitle(params: {
  sessionId: string
  userText: string
  assistantText: string
  store: AppStore
  emitEvent: (event: AgentStreamEvent) => void
  providerRegistry?: ProviderRegistry
}): Promise<string | null> {
  const { sessionId, userText, assistantText, store, emitEvent } = params
  const session: SessionDetail | null = store.getSession(sessionId)
  if (!session || session.titleLockedByUser) return null

  const cleanUser = userText.trim()
  const cleanAssistant = assistantText.trim()
  if (!cleanUser && !cleanAssistant) return null
  // Skip bare slash commands without meaningful prose
  if (/^\/[\w-]+$/.test(cleanUser) && !cleanAssistant) return null

  // Naming is local: never send an ACP conversation to an unrelated API provider.
  const candidate = deriveSmartLocalTitle(cleanUser, cleanAssistant)

  if (!candidate || candidate.length < 2 || candidate === session.title) {
    return null
  }

  // Re-check user lock right before persisting in case user renamed manually while model was running
  const latest = store.getSession(sessionId)
  if (!latest || latest.titleLockedByUser) return null

  store.updateSession(sessionId, { title: candidate })
  emitEvent({ type: 'session_title_updated', sessionId, title: candidate })
  return candidate
}
