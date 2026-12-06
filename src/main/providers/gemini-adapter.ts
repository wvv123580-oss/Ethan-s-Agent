import { GoogleGenAI, type Content, type FunctionDeclaration, type Part, type Schema, Type } from '@google/genai'
import type { ModelConfig, ProviderConfig } from '../../shared/types/provider'
import {
  normalizeMessagesForProtocol,
  type LLMProviderAdapter,
  type ProviderStreamChunk,
  type StreamChatRequest
} from './base'
import { detectThinkingSupport, resolveEffectiveThinking } from './thinking-detector'

function mapSchemaType(t: string): Type {
  switch (t.toLowerCase()) {
    case 'number':
      return Type.NUMBER
    case 'integer':
      return Type.INTEGER
    case 'boolean':
      return Type.BOOLEAN
    case 'array':
      return Type.ARRAY
    case 'object':
      return Type.OBJECT
    default:
      return Type.STRING
  }
}

function mapSchemaNode(node: Record<string, unknown>): Schema {
  const mappedType = mapSchemaType(typeof node.type === 'string' ? node.type : 'string')
  const out: Schema = { type: mappedType }
  if (typeof node.description === 'string' && node.description) {
    out.description = node.description
  }
  if (Array.isArray(node.enum) && node.enum.length > 0) {
    out.enum = node.enum.map(String)
  }
  if (mappedType === Type.ARRAY) {
    out.items =
      node.items && typeof node.items === 'object'
        ? mapSchemaNode(node.items as Record<string, unknown>)
        : { type: Type.STRING }
  }
  if (mappedType === Type.OBJECT && node.properties && typeof node.properties === 'object') {
    out.properties = Object.fromEntries(
      Object.entries(node.properties as Record<string, unknown>)
        .filter(([, v]) => Boolean(v && typeof v === 'object'))
        .map(([k, v]) => [k, mapSchemaNode(v as Record<string, unknown>)])
    )
    if (Array.isArray(node.required) && node.required.length > 0) {
      out.required = node.required.map(String)
    }
  }
  return out
}

export class GeminiAdapter implements LLMProviderAdapter {
  readonly providerId: string
  readonly protocol = 'gemini' as const
  private ai: GoogleGenAI
  private config: ProviderConfig

  constructor(config: ProviderConfig, apiKey: string | null) {
    this.providerId = config.id
    this.config = config
    this.ai = new GoogleGenAI({
      apiKey: apiKey || '',
      ...(config.baseUrl && config.baseUrl !== 'https://generativelanguage.googleapis.com'
        ? { httpOptions: { baseUrl: config.baseUrl, headers: config.customHeaders } }
        : Object.keys(config.customHeaders).length > 0
          ? { httpOptions: { headers: config.customHeaders } }
          : {})
    })
  }

  private toContents(req: StreamChatRequest): Content[] {
    const normalized = normalizeMessagesForProtocol(
      req.messages,
      this.protocol,
      this.providerId
    )
    const contents: Content[] = []
    for (const msg of normalized) {
      const parts: Part[] = []
      for (const b of msg.blocks) {
        if (b.type === 'text' && b.text) {
          parts.push({ text: b.text })
        } else if (b.type === 'image') {
          parts.push({ inlineData: { mimeType: b.mimeType, data: b.base64 } })
        } else if (b.type === 'tool_call') {
          parts.push({
            functionCall: {
              id: b.id,
              name: b.name,
              args: b.input
            }
          })
        } else if (b.type === 'tool_result') {
          parts.push({
            functionResponse: {
              id: b.toolCallId,
              name: b.name,
              response: { result: b.output, isError: Boolean(b.isError) }
            }
          })
        }
      }
      if (parts.length > 0) {
        contents.push({
          role: msg.role === 'assistant' ? 'model' : 'user',
          parts
        })
      }
    }
    return contents
  }

  async streamChat(
    req: StreamChatRequest,
    onChunk: (chunk: ProviderStreamChunk) => void,
    signal: AbortSignal
  ): Promise<void> {
    const declarations: FunctionDeclaration[] =
      req.capabilities.tools && req.tools.length > 0
        ? req.tools.map((t) => ({
            name: t.name,
            description: t.description,
            parameters: {
              type: Type.OBJECT,
              properties: Object.fromEntries(
                Object.entries(t.parameters.properties).map(([k, v]) => [
                  k,
                  mapSchemaNode(v as unknown as Record<string, unknown>)
                ])
              ),
              required: t.parameters.required
            }
          }))
        : []

    const thinkingCfg = resolveEffectiveThinking(
      this.protocol,
      req.capabilities,
      req.thinkingLevel
    )

    const stream = await this.ai.models.generateContentStream({
      model: req.model,
      contents: this.toContents(req),
      config: {
        abortSignal: signal,
        ...(req.systemPrompt.trim() ? { systemInstruction: req.systemPrompt } : {}),
        ...(declarations.length > 0 ? { tools: [{ functionDeclarations: declarations }] } : {}),
        ...(thinkingCfg.enabled
          ? {
              thinkingConfig: {
                includeThoughts: true,
                ...(thinkingCfg.geminiThinkingBudget !== undefined
                  ? { thinkingBudget: thinkingCfg.geminiThinkingBudget }
                  : {})
              }
            }
          : thinkingCfg.geminiThinkingBudget === 0
            ? { thinkingConfig: { thinkingBudget: 0 } }
            : {})
      }
    })

    for await (const chunk of stream) {
      const candidates = chunk.candidates ?? []
      for (const cand of candidates) {
        const parts = cand.content?.parts ?? []
        for (const p of parts) {
          const part = p as Part & { thought?: boolean }
          if (part.text) {
            if (part.thought) {
              onChunk({ type: 'thinking_delta', delta: part.text })
            } else {
              onChunk({ type: 'text_delta', delta: part.text })
            }
          }
          if (part.functionCall && part.functionCall.name) {
            onChunk({
              type: 'tool_call',
              id: part.functionCall.id || `gem_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              name: part.functionCall.name,
              input: (part.functionCall.args as Record<string, unknown>) ?? {}
            })
          }
        }
      }

      if (chunk.usageMetadata) {
        onChunk({
          type: 'usage',
          usage: {
            inputTokens: chunk.usageMetadata.promptTokenCount ?? 0,
            outputTokens: chunk.usageMetadata.candidatesTokenCount ?? 0
          }
        })
      }
    }
  }

  async testConnection(): Promise<{ ok: boolean; latencyMs: number; message: string }> {
    const start = Date.now()
    try {
      const pager = await this.ai.models.list({ config: { pageSize: 5 } })
      const count = pager.page?.length ?? 0
      const latencyMs = Date.now() - start
      return {
        ok: true,
        latencyMs,
        message: `Gemini 连通正常，返回 ${count}+ 个模型`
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
      const pager = await this.ai.models.list({ config: { pageSize: 30 } })
      const existing = new Map(this.config.models.map((m) => [m.id, m]))
      const results: ModelConfig[] = []
      for (const m of pager.page ?? []) {
        const rawName = (m.name || '').replace(/^models\//, '')
        if (!rawName.includes('gemini')) continue
        const prev = existing.get(rawName)
        if (prev) {
          results.push(prev)
        } else {
          const detected = detectThinkingSupport(this.protocol, rawName, {
            supportsThinking: Boolean((m as { thinking?: boolean }).thinking)
          })
          results.push({
            id: rawName,
            name: m.displayName || rawName,
            contextWindow: m.inputTokenLimit ?? 1000000,
            capabilities: {
              vision: true,
              thinking: detected.thinking,
              thinkingProfile: detected.thinkingProfile,
              thinkingAutoDetected: detected.thinkingAutoDetected,
              thinkingOverride: 'auto',
              tools: true,
              promptCache: false
            },
            enabled: true
          })
        }
      }
      return results.length > 0 ? results : this.config.models
    } catch {
      return this.config.models
    }
  }
}
