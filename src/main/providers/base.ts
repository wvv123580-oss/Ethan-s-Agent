import type { ThinkingLevel } from '../../shared/types/acp'
import type {
  ContentBlock,
  ModelCapabilities,
  ModelConfig,
  NormalizedMessage,
  ProviderProtocol,
  TokenUsage
} from '../../shared/types/provider'
import type { ToolDefinition } from '../../shared/types/tool'

export interface StreamChatRequest {
  model: string
  systemPrompt: string
  messages: NormalizedMessage[]
  tools: ToolDefinition[]
  capabilities: ModelCapabilities
  thinkingLevel?: ThinkingLevel
  temperature?: number
  maxTokens?: number
}

export type ProviderStreamChunk =
  | { type: 'thinking_delta'; delta: string; signature?: string }
  | { type: 'text_delta'; delta: string }
  | { type: 'tool_call'; id: string; name: string; input: Record<string, unknown> }
  | { type: 'usage'; usage: TokenUsage }

export interface LLMProviderAdapter {
  readonly providerId: string
  readonly protocol: ProviderProtocol
  streamChat(
    req: StreamChatRequest,
    onChunk: (chunk: ProviderStreamChunk) => void,
    signal: AbortSignal
  ): Promise<void>
  testConnection(): Promise<{ ok: boolean; latencyMs: number; message: string }>
  listModels(): Promise<ModelConfig[]>
}

/**
 * Normalizes stored vendor-neutral messages for a target provider protocol.
 * Safely strips foreign thinking blocks so mid-session model switching across
 * Anthropic / OpenAI / Gemini / DeepSeek / Ollama never fails protocol validation.
 */
export function normalizeMessagesForProtocol(
  messages: NormalizedMessage[],
  targetProtocol: ProviderProtocol,
  targetProviderId: string
): NormalizedMessage[] {
  const result: NormalizedMessage[] = []

  for (const msg of messages) {
    if (msg.role === 'system') continue

    const filteredBlocks: ContentBlock[] = []
    for (const block of msg.blocks) {
      if (block.type === 'thinking') {
        // Keep Anthropic thinking blocks only when talking back to the same Anthropic provider with signature
        if (
          targetProtocol === 'anthropic' &&
          block.originProtocol === 'anthropic' &&
          block.originProviderId === targetProviderId &&
          block.signature
        ) {
          filteredBlocks.push(block)
        }
        // Foreign thinking blocks are omitted from wire payload (kept in UI history)
        continue
      }
      filteredBlocks.push(block)
    }

    if (filteredBlocks.length > 0) {
      result.push({
        ...msg,
        blocks: filteredBlocks
      })
    }
  }

  return result
}
