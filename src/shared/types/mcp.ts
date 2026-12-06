export type McpTransportType = 'stdio' | 'sse' | 'streamable-http'

export interface McpServerConfig {
  id: string
  name: string
  transport: McpTransportType
  command?: string
  args?: string[]
  env?: Record<string, string>
  url?: string
  headers?: Record<string, string>
  enabled: boolean
  autoConnect: boolean
  description?: string
}

export interface McpToolInfo {
  name: string
  qualifiedName: string
  description: string
  readOnlyHint?: boolean
}

export type McpConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error'

export interface McpServerState {
  config: McpServerConfig
  status: McpConnectionStatus
  error?: string
  tools: McpToolInfo[]
  connectedAt?: number
}
