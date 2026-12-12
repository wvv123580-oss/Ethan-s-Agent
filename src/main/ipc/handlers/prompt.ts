import { ipcMain } from 'electron'
import { IPC_CHANNELS, type PromptEnhanceStreamEvent } from '../../../shared/ipc-channels'
import type { IpcContext } from '../context'

export function registerPromptHandlers(context: Pick<IpcContext, 'store' | 'providerRegistry'>): void {
  const { store, providerRegistry } = context
  const activeEnhancers = new Map<string, AbortController>()

  ipcMain.handle(IPC_CHANNELS.CHAT_ENHANCE_PROMPT_CANCEL, (_, requestId: string) => {
    const ctrl = activeEnhancers.get(requestId)
    if (ctrl) {
      ctrl.abort()
      activeEnhancers.delete(requestId)
    }
  })

  // Prompt Enhancement (Streaming AI-assisted when a cheap/custom API model is ready, graceful local fallback otherwise)
  ipcMain.handle(
    IPC_CHANNELS.CHAT_ENHANCE_PROMPT,
    async (event, draft: string, sessionId?: string, requestId?: string) => {
      const emitStream = (payload: PromptEnhanceStreamEvent): void => {
        if (!requestId) return
        try {
          if (!event.sender.isDestroyed()) {
            event.sender.send(IPC_CHANNELS.CHAT_ENHANCE_PROMPT_STREAM, payload)
          }
        } catch {
          // ignore closed renderer
        }
      }

      const clean = (draft || '').trim()
      if (!clean) {
        if (requestId) emitStream({ requestId, done: true, mode: 'local' })
        return { ok: false, text: '', mode: 'local' as const }
      }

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
        const enhancerCfg = store.getSettings().promptEnhancer
        const isReady = (p: (typeof providers)[number] | undefined): p is (typeof providers)[number] =>
          Boolean(p && p.enabled && (p.hasApiKey || !p.requiresApiKey))

        // Priority: 1) User-configured prompt enhancer provider -> 2) Configured DeepSeek (cheap & fast default)
        // -> 3) Active session's custom API provider -> 4) Any ready provider with models
        const configuredProvider = enhancerCfg?.providerId
          ? providers.find((p) => p.id === enhancerCfg.providerId)
          : undefined
        const deepseekProvider = providers.find((p) => p.id === 'deepseek')
        const sessionProvider =
          sess && sess.engineType === 'third-party-api'
            ? providers.find((p) => p.id === sess.providerId)
            : undefined

        const targetProvider =
          (isReady(configuredProvider) ? configuredProvider : undefined) ??
          (isReady(deepseekProvider) ? deepseekProvider : undefined) ??
          (isReady(sessionProvider) && sessionProvider.models.some((m) => m.enabled) ? sessionProvider : undefined) ??
          providers.find((p) => isReady(p) && p.models.some((m) => m.enabled))

        if (!targetProvider) {
          const fallback = localEnhance(clean)
          emitStream({ requestId: requestId ?? '', delta: fallback, done: true, mode: 'local' })
          return { ok: true, text: fallback, mode: 'local' as const }
        }

        const defaultCheapModel =
          targetProvider.id === 'deepseek' ? 'deepseek-chat' : undefined
        const modelId =
          (enhancerCfg?.providerId === targetProvider.id && enhancerCfg.modelId?.trim()) ||
          (targetProvider.id === 'deepseek'
            ? targetProvider.models.find((m) => m.enabled && /chat/i.test(m.id))?.id ||
              targetProvider.models.find((m) => m.enabled)?.id ||
              defaultCheapModel
            : undefined) ||
          (sess?.providerId === targetProvider.id && sess.modelId) ||
          targetProvider.models.find((m) => m.enabled)?.id ||
          targetProvider.models[0]?.id ||
          defaultCheapModel

        if (!modelId) {
          const fallback = localEnhance(clean)
          emitStream({ requestId: requestId ?? '', delta: fallback, done: true, mode: 'local' })
          return { ok: true, text: fallback, mode: 'local' as const }
        }

        const styleInstruction =
          enhancerCfg?.style === 'coding'
            ? '偏工程开发视角：明确目标、涉及模块/边界约束、以及可验证的验收标准。'
            : enhancerCfg?.style === 'concise'
              ? '偏极简精炼风格：去掉口语和冗余修饰，直接提炼成紧凑清晰的指令。'
              : '偏均衡结构化风格：改写为清晰、具体、可执行的提问。'
        const extraRule = enhancerCfg?.customInstruction?.trim()
          ? `\n附加要求：${enhancerCfg.customInstruction.trim()}`
          : ''
        const enhancerSystemPrompt = `你是一位提示词优化专家。请将用户的简短想法改写为更高质量的提问，保留用户的原意与语种，不要回答问题本身，只直接输出优化后的提示词文本（不要加引号或多余前后缀说明）。\n${styleInstruction}${extraRule}`

        const { adapter } = providerRegistry.getAdapter(targetProvider.id)
        const controller = new AbortController()
        if (requestId) {
          activeEnhancers.set(requestId, controller)
        }
        let timedOut = false
        const timer = setTimeout(() => {
          timedOut = true
          controller.abort()
        }, 20_000)
        const modelLabel = `${targetProvider.name} · ${modelId}`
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
              systemPrompt: enhancerSystemPrompt,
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
              if (chunk.type === 'text_delta' && chunk.delta) {
                enhanced += chunk.delta
                emitStream({
                  requestId: requestId ?? '',
                  delta: chunk.delta,
                  mode: 'ai',
                  modelLabel
                })
              }
            },
            controller.signal
          )
        } catch (err) {
          if (controller.signal.aborted && !timedOut) {
            emitStream({ requestId: requestId ?? '', done: true, aborted: true, mode: 'ai', modelLabel })
            return { ok: false, text: '', mode: 'ai' as const, modelLabel, aborted: true }
          }
          throw err
        } finally {
          clearTimeout(timer)
          if (requestId) activeEnhancers.delete(requestId)
        }

        if (controller.signal.aborted && !timedOut) {
          emitStream({ requestId: requestId ?? '', done: true, aborted: true, mode: 'ai', modelLabel })
          return { ok: false, text: '', mode: 'ai' as const, modelLabel, aborted: true }
        }

        const resultText = enhanced.trim()
        if (resultText) {
          emitStream({ requestId: requestId ?? '', done: true, mode: 'ai', modelLabel })
          return { ok: true, text: resultText, mode: 'ai' as const, modelLabel }
        }
        const fallback = localEnhance(clean)
        emitStream({ requestId: requestId ?? '', delta: fallback, done: true, mode: 'local' })
        return { ok: true, text: fallback, mode: 'local' as const }
      } catch {
        const fallback = localEnhance(clean)
        emitStream({ requestId: requestId ?? '', delta: fallback, done: true, mode: 'local' })
        return { ok: true, text: fallback, mode: 'local' as const }
      }
    }
  )

}
