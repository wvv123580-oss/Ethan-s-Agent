import { ipcMain } from 'electron'
import { IPC_CHANNELS } from '../../../shared/ipc-channels'
import type { IpcContext } from '../context'

export function registerPromptHandlers(context: Pick<IpcContext, 'store' | 'providerRegistry'>): void {
  const { store, providerRegistry } = context

  // Prompt Enhancement (AI-assisted when a custom API model is ready, graceful local fallback otherwise)
  ipcMain.handle(
    IPC_CHANNELS.CHAT_ENHANCE_PROMPT,
    async (_, draft: string, sessionId?: string) => {
      const clean = (draft || '').trim()
      if (!clean) return { ok: false, text: '', mode: 'local' as const }

      const localEnhance = (raw: string): string => {
        const lines = raw
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean)
        if (lines.length === 0) return raw
        if (raw.includes('**目标**') && raw.includes('**要求**')) {
          return `${raw.trim()}\n\n**验收标准**：\n- 请确保改动边界清晰、无副作用，并给出可验证的结果说明。`
        }
        if (lines.length > 1) {
          const bulletLines = lines
            .map((l, idx) => (/^(\d+[.)、]|[-*•])/.test(l) ? l : `${idx + 1}. ${l}`))
            .join('\n')
          return `请按以下结构化需求逐步完成，并保证结果准确、可直接落地：\n\n**需求清单**：\n${bulletLines}\n\n**执行要求**：\n1. 先梳理涉及模块与边界条件，再执行具体修改或分析；\n2. 如涉及代码或文件改动，请直接完成并核对验证结果；\n3. 输出简明结论与变更要点，避免冗余表述。`
        }
        return `请帮我完成以下任务，并确保结果清晰、准确、可直接落地：\n\n**目标**：${raw}\n\n**要求**：\n1. 先简明给出核心结论或方案步骤；\n2. 如有需要修改文件或查证信息，请直接执行并核对结果；\n3. 输出结构化内容，避免冗余废话。`
      }

      try {
        const sess = sessionId ? store.getSession(sessionId) : null
        const providers = store.listProviders()
        const targetProvider =
          (sess && sess.engineType === 'third-party-api'
            ? providers.find(
                (p) =>
                  p.id === sess.providerId &&
                  p.enabled &&
                  (p.hasApiKey || !p.requiresApiKey) &&
                  p.models.some((m) => m.enabled)
              )
            : undefined) ??
          providers.find(
            (p) =>
              p.enabled &&
              (p.hasApiKey || !p.requiresApiKey) &&
              p.models.some((m) => m.enabled)
          )

        if (!targetProvider) {
          return { ok: true, text: localEnhance(clean), mode: 'local' as const }
        }

        const modelId =
          (sess?.providerId === targetProvider.id && sess.modelId) ||
          targetProvider.models.find((m) => m.enabled)?.id ||
          targetProvider.models[0]?.id

        if (!modelId) {
          return { ok: true, text: localEnhance(clean), mode: 'local' as const }
        }

        const { adapter } = providerRegistry.getAdapter(targetProvider.id)
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), 12_000)
        let enhanced = ''
        try {
          await adapter.streamChat(
            {
              model: modelId,
              capabilities: targetProvider.models.find((m) => m.id === modelId)?.capabilities ?? {
                thinking: false,
                vision: false,
                tools: false,
                promptCache: false
              },
              systemPrompt:
                '你是一位提示词优化专家。请将用户的简短想法改写为一条更清晰、具体、结构化的提问，保留用户的原意与语种，不要回答问题本身，只直接输出优化后的提示词文本（不要加引号或多余前后缀说明）。',
              messages: [
                {
                  id: 'enhance_user',
                  sessionId: 'enhance',
                  turnId: 'enhance',
                  role: 'user',
                  blocks: [{ type: 'text', text: clean }],
                  createdAt: Date.now()
                }
              ],
              tools: [],
              thinkingLevel: 'off'
            },
            (chunk) => {
              if (chunk.type === 'text_delta') enhanced += chunk.delta
            },
            controller.signal
          )
        } finally {
          clearTimeout(timer)
        }

        const resultText = enhanced.trim()
        return resultText
          ? { ok: true, text: resultText, mode: 'ai' as const }
          : { ok: true, text: localEnhance(clean), mode: 'local' as const }
      } catch {
        return { ok: true, text: localEnhance(clean), mode: 'local' as const }
      }
    }
  )

}
