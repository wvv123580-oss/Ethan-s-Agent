export type ProviderProtocol = 'openai-compatible' | 'anthropic' | 'gemini'

export type ThinkingProfile =
  | 'openai-effort'
  | 'anthropic-budget'
  | 'gemini-level'
  | 'deepseek-reasoning'
  | 'none'

export type ThinkingOverride = 'auto' | 'force_on' | 'force_off'

export interface ModelCapabilities {
  vision: boolean
  thinking: boolean
  tools: boolean
  promptCache: boolean
  thinkingProfile?: ThinkingProfile
  thinkingAutoDetected?: boolean
  thinkingOverride?: ThinkingOverride
}

export interface ModelConfig {
  id: string
  name: string
  contextWindow: number
  capabilities: ModelCapabilities
  enabled: boolean
}

export interface ProviderConfig {
  id: string
  name: string
  protocol: ProviderProtocol
  baseUrl: string
  hasApiKey: boolean
  requiresApiKey: boolean
  customHeaders: Record<string, string>
  models: ModelConfig[]
  enabled: boolean
  isBuiltin: boolean
}

export interface ProviderInput extends Omit<ProviderConfig, 'hasApiKey'> {
  apiKey?: string
}

export interface TextContentBlock {
  type: 'text'
  text: string
}

export interface ThinkingContentBlock {
  type: 'thinking'
  thinking: string
  signature?: string
  originProviderId?: string
  originProtocol?: ProviderProtocol
}

export interface ImageContentBlock {
  type: 'image'
  mimeType: string
  base64: string
  name?: string
}

export interface ToolCallContentBlock {
  type: 'tool_call'
  id: string
  name: string
  input: Record<string, unknown>
}

export interface ToolResultContentBlock {
  type: 'tool_result'
  toolCallId: string
  name: string
  output: string
  isError?: boolean
}

export type ContentBlock =
  | TextContentBlock
  | ThinkingContentBlock
  | ImageContentBlock
  | ToolCallContentBlock
  | ToolResultContentBlock

export interface TokenUsage {
  inputTokens: number
  outputTokens: number
  cacheReadTokens?: number
  cacheWriteTokens?: number
}

export interface NormalizedMessage {
  id: string
  sessionId: string
  turnId: string
  role: 'user' | 'assistant' | 'system'
  blocks: ContentBlock[]
  providerId?: string
  modelId?: string
  usage?: TokenUsage
  createdAt: number
}

export type SearchEngineId =
  | 'tavily'
  | 'bocha'
  | 'brave'
  | 'exa'
  | 'searxng'
  | 'duckduckgo'

export interface SearchEngineConfig {
  id: SearchEngineId
  name: string
  enabled: boolean
  priority: number
  requiresApiKey: boolean
  hasApiKey: boolean
  baseUrl?: string
  description: string
}
