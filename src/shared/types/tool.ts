import type { WebPreviewRecord } from './agent'

export type ToolRiskLevel = 'read' | 'write' | 'delete' | 'exec' | 'network'

export interface ToolParameterSchema {
  type: 'object'
  properties: Record<
    string,
    {
      type: string
      description: string
      enum?: string[]
      items?: { type: string }
    }
  >
  required?: string[]
}

export interface ToolDefinition {
  name: string
  description: string
  riskLevel: ToolRiskLevel
  parameters: ToolParameterSchema
  source?: string // 'builtin' or 'mcp:<serverId>' for v1.5 MCP readiness
}

export interface ToolExecutionContext {
  sessionId: string
  turnId: string
  toolCallId: string
  workspaceRoot: string | null
  signal: AbortSignal
  emitOutput: (chunk: string) => void
  emitWebPreview: (preview: WebPreviewRecord) => void
}

export interface ToolExecutionResult {
  output: string
  isError?: boolean
  metadata?: Record<string, unknown>
}
