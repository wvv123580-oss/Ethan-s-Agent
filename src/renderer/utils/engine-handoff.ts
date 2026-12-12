import type { SessionEngineType } from '../../shared/types/acp'
import type { SessionDetail } from '../../shared/types/workspace'
import { ENGINE_LABELS } from '../components/workbench/engine-labels'

/**
 * Builds a concise, structured cross-engine handoff brief from the current session
 * so another engine (e.g. Antigravity -> Codex ACP or Codex -> Custom API) can continue seamlessly.
 */
export function buildEngineHandoffPrompt(
  session: SessionDetail,
  targetEngine: SessionEngineType
): string {
  const fromLabel = ENGINE_LABELS[session.engineType]
  const toLabel = ENGINE_LABELS[targetEngine]
  const recentMessages = session.messages
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .slice(-6)
    .map((m) => {
      const text = m.blocks
        .filter((b) => b.type === 'text')
        .map((b) => (b.type === 'text' ? b.text : ''))
        .join('\n')
        .trim()
      if (!text) return null
      const clipped = text.length > 420 ? `${text.slice(0, 420)}…` : text
      return `- **${m.role === 'user' ? '用户' : '上一引擎'}**: ${clipped}`
    })
    .filter(Boolean)

  const changedFiles = [...new Set((session.changes ?? []).filter((c) => !c.undone).map((c) => c.relativePath))]

  const sections = [
    `[跨引擎接力简报 · ${fromLabel} → ${toLabel}]`,
    `原会话主题：${session.title}`,
    changedFiles.length > 0 ? `已修改文件：\n${changedFiles.map((f) => `- ${f}`).join('\n')}` : '',
    recentMessages.length > 0 ? `近期对话脉络：\n${recentMessages.join('\n')}` : '',
    '请基于以上工作区现状与上下文继续推进，先快速核对关键文件，不要重复已完成的工作。'
  ].filter(Boolean)

  return sections.join('\n\n')
}
