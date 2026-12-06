import OpenAI from 'openai'
import type { ChatCompletionMessageParam, ChatCompletionTool } from 'openai/resources/chat/completions'
import type { ModelConfig, ProviderConfig } from '../../shared/types/provider'
import {
  normalizeMessagesForProtocol,
  type LLMProviderAdapter,
  type ProviderStreamChunk,
  type StreamChatRequest
} from './base'
import { detectThinkingSupport, resolveEffectiveThinking } from './thinking-detector'

export class OpenAIAdapter implements LLMProviderAdapter {
  readonly providerId: string
  readonly protocol = 'openai-compatible' as const
  private client: OpenAI
  private config: ProviderConfig

  constructor(config: ProviderConfig, apiKey: string | null) {
    this.providerId = config.id
    this.config = config
    this.client = new OpenAI({
      apiKey: apiKey || 'local-no-key',
      baseURL: config.baseUrl || 'https://api.openai.com/v1',
      defaultHeaders: config.customHeaders
    })
  }

  private toWireMessages(req: StreamChatRequest): ChatCompletionMessageParam[] {
    const normalized = normalizeMessagesForProtocol(
      req.messages,
      this.protocol,
      this.providerId
    )
    const wire: ChatCompletionMessageParam[] = []
    if (req.systemPrompt.trim()) {
      wire.push({ role: 'system', content: req.systemPrompt })
    }

    for (const msg of normalized) {
      if (msg.role === 'user') {
        const toolResults = msg.blocks.filter((b) => b.type === 'tool_result')
        if (toolResults.length > 0) {
          for (const tr of toolResults) {
            if (tr.type === 'tool_result') {
              wire.push({
                role: 'tool',
                tool_call_id: tr.toolCallId,
                content: tr.output
              })
            }
          }
        }
        const contentParts: Array<
          | { type: 'text'; text: string }
          | { type: 'image_url'; image_url: { url: string } }
        > = []
        for (const b of msg.blocks) {
          if (b.type === 'text' && b.text) {
            contentParts.push({ type: 'text', text: b.text })
          } else if (b.type === 'image') {
            contentParts.push({
              type: 'image_url',
              image_url: { url: `data:${b.mimeType};base64,${b.base64}` }
            })
          }
        }
        if (contentParts.length === 1 && contentParts[0].type === 'text') {
          wire.push({ role: 'user', content: contentParts[0].text })
        } else if (contentParts.length > 0) {
          wire.push({ role: 'user', content: contentParts })
        }
      } else if (msg.role === 'assistant') {
        const text = msg.blocks
          .filter((b) => b.type === 'text')
          .map((b) => (b.type === 'text' ? b.text : ''))
          .join('')
        const toolCalls = msg.blocks
          .filter((b) => b.type === 'tool_call')
          .map((b) => {
            if (b.type !== 'tool_call') throw new Error('unreachable')
            return {
              id: b.id,
              type: 'function' as const,
              function: {
                name: b.name,
                arguments: JSON.stringify(b.input ?? {})
              }
            }
          })
        if (toolCalls.length > 0) {
          wire.push({
            role: 'assistant',
            content: text || null,
            tool_calls: toolCalls
          })
        } else if (text) {
          wire.push({ role: 'assistant', content: text })
        }
      }
    }

    return wire
  }

  async streamChat(
    req: StreamChatRequest,
    onChunk: (chunk: ProviderStreamChunk) => void,
    signal: AbortSignal
  ): Promise<void> {
    const tools: ChatCompletionTool[] | undefined =
      req.capabilities.tools && req.tools.length > 0
        ? req.tools.map((t) => ({
            type: 'function',
            function: {
              name: t.name,
              description: t.description,
              parameters: t.parameters as unknown as Record<string, unknown>
            }
          }))
        : undefined

    const thinkingCfg = resolveEffectiveThinking(
      this.protocol,
      req.capabilities,
      req.thinkingLevel
    )

    const stream = await this.client.chat.completions.create(
      {
        model: req.model,
        messages: this.toWireMessages(req),
        tools,
        stream: true,
        stream_options: { include_usage: true },
        ...(thinkingCfg.enabled && thinkingCfg.openaiReasoningEffort
          ? { reasoning_effort: thinkingCfg.openaiReasoningEffort }
          : {}),
        ...(req.maxTokens ? { max_tokens: req.maxTokens } : {})
      },
      { signal }
    )

    const pendingTools = new Map<number, { id: string; name: string; args: string }>()

    for await (const chunk of stream) {
      const choice = chunk.choices?.[0]
      const delta = choice?.delta as
        | (typeof choice.delta & { reasoning_content?: string; reasoning?: string })
        | undefined

      if (delta?.reasoning_content) {
        onChunk({ type: 'thinking_delta', delta: delta.reasoning_content })
      } else if (delta?.reasoning) {
        onChunk({ type: 'thinking_delta', delta: delta.reasoning })
      }

      if (delta?.content) {
        onChunk({ type: 'text_delta', delta: delta.content })
      }

      if (delta?.tool_calls) {
        for (const tc of delta.tool_calls) {
          const idx = tc.index ?? 0
          const existing = pendingTools.get(idx) ?? {
            id: tc.id || `call_${idx}_${Date.now()}`,
            name: '',
            args: ''
          }
          if (tc.id) existing.id = tc.id
          if (tc.function?.name) existing.name += tc.function.name
          if (tc.function?.arguments) existing.args += tc.function.arguments
          pendingTools.set(idx, existing)
        }
      }

      if (chunk.usage) {
        onChunk({
          type: 'usage',
          usage: {
            inputTokens: chunk.usage.prompt_tokens ?? 0,
            outputTokens: chunk.usage.completion_tokens ?? 0
          }
        })
      }
    }

    for (const [, tc] of [...pendingTools.entries()].sort((a, b) => a[0] - b[0])) {
      let parsed: Record<string, unknown> = {}
      try {
        parsed = tc.args ? (JSON.parse(tc.args) as Record<string, unknown>) : {}
      } catch {
        parsed = { raw: tc.args }
      }
      onChunk({
        type: 'tool_call',
        id: tc.id,
        name: tc.name,
        input: parsed
      })
    }
  }

  async testConnection(): Promise<{ ok: boolean; latencyMs: number; message: string }> {
    const start = Date.now()
    try {
      const res = await this.client.models.list()
      const latencyMs = Date.now() - start
      return {
        ok: true,
        latencyMs,
        message: `连接成功，发现 ${res.data?.length ?? 0} 个模型`
      }
    } catch (err) {
      const latencyMs = Date.now() - start
      return {
        ok: false,
        latencyMs,
        message: err instanceof Error ? err.message : String(err)
      }
    }
  }

  async listModels(): Promise<ModelConfig[]> {
    const res = await this.client.models.list()
    const existingById = new Map(this.config.models.map((m) => [m.id, m]))
    return (res.data ?? []).slice(0, 120).map((item) => {
      const prev = existingById.get(item.id)
      if (prev) return prev
      const lower = item.id.toLowerCase()
      const rawItem = item as unknown as {
        supported_parameters?: string[]
        context_length?: number
      }
      const detected = detectThinkingSupport(this.protocol, item.id, {
        supportedParameters: rawItem.supported_parameters
      })
      return {
        id: item.id,
        name: item.id,
        contextWindow: rawItem.context_length ?? 128000,
        capabilities: {
          vision:
            lower.includes('vision') ||
            lower.includes('4o') ||
            lower.includes('vl') ||
            lower.includes('gemini') ||
            lower.includes('claude'),
          thinking: detected.thinking,
          thinkingProfile: detected.thinkingProfile,
          thinkingAutoDetected: detected.thinkingAutoDetected,
          thinkingOverride: 'auto',
          tools: !lower.includes('reasoner'),
          promptCache: false
        },
        enabled: true
      }
    })
  }
}
