import Anthropic from '@anthropic-ai/sdk'
import type {
  ContentBlockParam,
  MessageParam,
  TextBlockParam,
  Tool
} from '@anthropic-ai/sdk/resources/messages'
import type { ModelConfig, ProviderConfig } from '../../shared/types/provider'
import {
  normalizeMessagesForProtocol,
  type LLMProviderAdapter,
  type ProviderStreamChunk,
  type StreamChatRequest
} from './base'
import { detectThinkingSupport, resolveEffectiveThinking } from './thinking-detector'

export function buildAnthropicPayload(
  req: StreamChatRequest,
  providerId: string
): {
  system?: TextBlockParam[]
  messages: MessageParam[]
} {
  const normalized = normalizeMessagesForProtocol(req.messages, 'anthropic', providerId)
  const useCache = req.capabilities.promptCache

  const system: TextBlockParam[] | undefined = req.systemPrompt.trim()
    ? [
        {
          type: 'text',
          text: req.systemPrompt,
          ...(useCache ? { cache_control: { type: 'ephemeral' } } : {})
        }
      ]
    : undefined

  const messages: MessageParam[] = []
  for (const msg of normalized) {
    if (msg.role === 'user') {
      const content: ContentBlockParam[] = []
      for (const b of msg.blocks) {
        if (b.type === 'text' && b.text) {
          content.push({ type: 'text', text: b.text })
        } else if (b.type === 'image') {
          content.push({
            type: 'image',
            source: {
              type: 'base64',
              media_type: b.mimeType as 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp',
              data: b.base64
            }
          })
        } else if (b.type === 'tool_result') {
          content.push({
            type: 'tool_result',
            tool_use_id: b.toolCallId,
            content: b.output,
            is_error: b.isError
          })
        }
      }
      if (content.length > 0) messages.push({ role: 'user', content })
    } else if (msg.role === 'assistant') {
      const content: ContentBlockParam[] = []
      for (const b of msg.blocks) {
        if (b.type === 'thinking' && b.signature) {
          content.push({
            type: 'thinking',
            thinking: b.thinking,
            signature: b.signature
          } as unknown as ContentBlockParam)
        } else if (b.type === 'text' && b.text) {
          content.push({ type: 'text', text: b.text })
        } else if (b.type === 'tool_call') {
          content.push({
            type: 'tool_use',
            id: b.id,
            name: b.name,
            input: b.input ?? {}
          })
        }
      }
      if (content.length > 0) messages.push({ role: 'assistant', content })
    }
  }

  // Inject ephemeral breakpoint on the last user message when prompt caching is enabled
  if (useCache && messages.length > 0) {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === 'user' && Array.isArray(messages[i].content)) {
        const blocks = messages[i].content as ContentBlockParam[]
        const last = blocks[blocks.length - 1]
        if (last && (last.type === 'text' || last.type === 'tool_result')) {
          ;(last as TextBlockParam).cache_control = { type: 'ephemeral' }
        }
        break
      }
    }
  }

  return { system, messages }
}

export class AnthropicAdapter implements LLMProviderAdapter {
  readonly providerId: string
  readonly protocol = 'anthropic' as const
  private client: Anthropic
  private config: ProviderConfig

  constructor(config: ProviderConfig, apiKey: string | null) {
    this.providerId = config.id
    this.config = config
    this.client = new Anthropic({
      apiKey: apiKey || '',
      baseURL: config.baseUrl || undefined,
      defaultHeaders: config.customHeaders
    })
  }

  async streamChat(
    req: StreamChatRequest,
    onChunk: (chunk: ProviderStreamChunk) => void,
    signal: AbortSignal
  ): Promise<void> {
    const { system, messages } = buildAnthropicPayload(req, this.providerId)
    const tools: Tool[] | undefined =
      req.capabilities.tools && req.tools.length > 0
        ? req.tools.map((t) => ({
            name: t.name,
            description: t.description,
            input_schema: t.parameters as Tool.InputSchema
          }))
        : undefined

    const thinkingCfg = resolveEffectiveThinking(
      this.protocol,
      req.capabilities,
      req.thinkingLevel
    )
    const budget = thinkingCfg.anthropicBudgetTokens ?? 4096
    const maxTokens = Math.max(req.maxTokens ?? 8192, thinkingCfg.enabled ? budget + 4096 : 8192)

    const stream = this.client.messages.stream(
      {
        model: req.model,
        max_tokens: maxTokens,
        system,
        messages,
        tools,
        ...(thinkingCfg.enabled
          ? { thinking: { type: 'enabled', budget_tokens: budget } }
          : {})
      },
      { signal }
    )

    const toolBlocks = new Map<number, { id: string; name: string; json: string }>()
    let inputTokens = 0
    let outputTokens = 0
    let cacheReadTokens = 0
    let cacheWriteTokens = 0

    for await (const event of stream) {
      if (event.type === 'message_start') {
        inputTokens = event.message.usage?.input_tokens ?? 0
        cacheReadTokens =
          (event.message.usage as { cache_read_input_tokens?: number } | undefined)
            ?.cache_read_input_tokens ?? 0
        cacheWriteTokens =
          (event.message.usage as { cache_creation_input_tokens?: number } | undefined)
            ?.cache_creation_input_tokens ?? 0
      } else if (event.type === 'content_block_start') {
        if (event.content_block.type === 'tool_use') {
          toolBlocks.set(event.index, {
            id: event.content_block.id,
            name: event.content_block.name,
            json: ''
          })
        }
      } else if (event.type === 'content_block_delta') {
        const delta = event.delta as {
          type: string
          text?: string
          thinking?: string
          signature?: string
          partial_json?: string
        }
        if (delta.type === 'thinking_delta' && delta.thinking) {
          onChunk({ type: 'thinking_delta', delta: delta.thinking })
        } else if (delta.type === 'signature_delta' && delta.signature) {
          onChunk({ type: 'thinking_delta', delta: '', signature: delta.signature })
        } else if (delta.type === 'text_delta' && delta.text) {
          onChunk({ type: 'text_delta', delta: delta.text })
        } else if (delta.type === 'input_json_delta' && delta.partial_json) {
          const tb = toolBlocks.get(event.index)
          if (tb) tb.json += delta.partial_json
        }
      } else if (event.type === 'content_block_stop') {
        const tb = toolBlocks.get(event.index)
        if (tb) {
          let parsed: Record<string, unknown> = {}
          try {
            parsed = tb.json ? (JSON.parse(tb.json) as Record<string, unknown>) : {}
          } catch {
            parsed = { raw: tb.json }
          }
          onChunk({ type: 'tool_call', id: tb.id, name: tb.name, input: parsed })
          toolBlocks.delete(event.index)
        }
      } else if (event.type === 'message_delta') {
        outputTokens = event.usage?.output_tokens ?? outputTokens
      }
    }

    onChunk({
      type: 'usage',
      usage: {
        inputTokens,
        outputTokens,
        cacheReadTokens,
        cacheWriteTokens
      }
    })
  }

  async testConnection(): Promise<{ ok: boolean; latencyMs: number; message: string }> {
    const start = Date.now()
    try {
      const models = await this.client.models.list({ limit: 10 })
      const latencyMs = Date.now() - start
      return {
        ok: true,
        latencyMs,
        message: `Anthropic 连通正常，可用模型 ${models.data?.length ?? 0}+ 个`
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
    try {
      const res = await this.client.models.list({ limit: 50 })
      const existing = new Map(this.config.models.map((m) => [m.id, m]))
      return (res.data ?? []).map((item) => {
        const prev = existing.get(item.id)
        if (prev) return prev
        const detected = detectThinkingSupport(this.protocol, item.id)
        return {
          id: item.id,
          name: item.display_name || item.id,
          contextWindow: 200000,
          capabilities: {
            vision: true,
            thinking: detected.thinking,
            thinkingProfile: detected.thinkingProfile,
            thinkingAutoDetected: detected.thinkingAutoDetected,
            thinkingOverride: 'auto',
            tools: true,
            promptCache: true
          },
          enabled: true
        }
      })
    } catch {
      return this.config.models
    }
  }
}
