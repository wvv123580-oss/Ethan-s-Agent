import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import type {
  McpConnectionStatus,
  McpServerConfig,
  McpServerState,
  McpToolInfo
} from '../../shared/types/mcp'
import type { ToolParameterSchema } from '../../shared/types/tool'
import type { AppStore } from '../storage/store'
import type { RegisteredTool, ToolRegistry } from '../tools/registry'

interface ActiveMcpConnection {
  client: Client
  transport: StdioClientTransport | SSEClientTransport | StreamableHTTPClientTransport
  tools: McpToolInfo[]
  connectedAt: number
}

export function sanitizeMcpIdentifier(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
  return cleaned || 'server'
}

export function buildMcpQualifiedToolName(serverName: string, toolName: string): string {
  const serverSlug = sanitizeMcpIdentifier(serverName).slice(0, 24)
  const toolSlug = sanitizeMcpIdentifier(toolName).slice(0, 36)
  return `mcp__${serverSlug}__${toolSlug}`
}

function formatMcpCallResult(result: unknown): { output: string; isError: boolean } {
  if (!result || typeof result !== 'object') {
    return { output: String(result ?? ''), isError: false }
  }
  const obj = result as {
    content?: Array<Record<string, unknown>>
    isError?: boolean
    structuredContent?: unknown
  }
  const parts: string[] = []
  if (Array.isArray(obj.content)) {
    for (const item of obj.content) {
      if (item.type === 'text' && typeof item.text === 'string') {
        parts.push(item.text)
      } else if (item.type === 'resource' && item.resource && typeof item.resource === 'object') {
        const res = item.resource as { uri?: string; text?: string }
        parts.push(res.text ? `[Resource ${res.uri ?? ''}]\n${res.text}` : `[Resource ${res.uri ?? ''}]`)
      } else if (item.type === 'image') {
        parts.push(`[Image: ${String(item.mimeType ?? 'image/*')}]`)
      } else {
        parts.push(JSON.stringify(item))
      }
    }
  }
  if (parts.length === 0 && obj.structuredContent !== undefined) {
    parts.push(JSON.stringify(obj.structuredContent, null, 2))
  }
  return {
    output: parts.join('\n\n') || '(MCP 工具执行完成，无输出内容)',
    isError: Boolean(obj.isError)
  }
}

export class McpManager {
  private connections = new Map<string, ActiveMcpConnection>()
  private statuses = new Map<string, { status: McpConnectionStatus; error?: string }>()

  constructor(
    private store: AppStore,
    private registry: ToolRegistry
  ) {}

  listStates(): McpServerState[] {
    return this.store.listMcpServers().map((config) => this.buildState(config))
  }

  private buildState(config: McpServerConfig): McpServerState {
    const active = this.connections.get(config.id)
    const st = this.statuses.get(config.id)
    return {
      config,
      status: active ? 'connected' : (st?.status ?? 'disconnected'),
      error: active ? undefined : st?.error,
      tools: active?.tools ?? [],
      connectedAt: active?.connectedAt
    }
  }

  async saveServer(config: McpServerConfig): Promise<McpServerState> {
    const saved = this.store.saveMcpServer(config)
    if (this.connections.has(saved.id)) {
      await this.disconnectServer(saved.id)
      if (saved.enabled) {
        return this.connectServer(saved.id)
      }
    }
    return this.buildState(saved)
  }

  async deleteServer(serverId: string): Promise<void> {
    await this.disconnectServer(serverId)
    this.statuses.delete(serverId)
    this.store.deleteMcpServer(serverId)
  }

  async connectServer(serverId: string): Promise<McpServerState> {
    const config = this.store.getMcpServer(serverId)
    if (!config) {
      throw new Error(`MCP 服务器不存在: ${serverId}`)
    }

    await this.disconnectServer(serverId)
    this.statuses.set(serverId, { status: 'connecting' })

    let client: Client | null = null
    let transport: StdioClientTransport | SSEClientTransport | StreamableHTTPClientTransport | null = null

    try {
      client = new Client(
        { name: 'ethans-agent', version: '1.3.0' },
        { capabilities: {} }
      )

      if (config.transport === 'stdio') {
        const command = config.command?.trim()
        if (!command) throw new Error('Stdio 传输模式必须填写启动命令 (command)')
        const mergedEnv: Record<string, string> = {}
        for (const [k, v] of Object.entries(process.env)) {
          if (typeof v === 'string') mergedEnv[k] = v
        }
        for (const [k, v] of Object.entries(config.env ?? {})) {
          mergedEnv[k] = v
        }
        transport = new StdioClientTransport({
          command,
          args: config.args ?? [],
          env: mergedEnv,
          stderr: 'pipe'
        })
      } else if (config.transport === 'sse') {
        const url = config.url?.trim()
        if (!url) throw new Error('SSE 传输模式必须填写服务端 URL')
        transport = new SSEClientTransport(new URL(url), {
          requestInit: config.headers ? { headers: config.headers } : undefined
        })
      } else {
        const url = config.url?.trim()
        if (!url) throw new Error('Streamable HTTP 传输模式必须填写服务端 URL')
        transport = new StreamableHTTPClientTransport(new URL(url), {
          requestInit: config.headers ? { headers: config.headers } : undefined
        })
      }

      await client.connect(transport)
      const listRes = await client.listTools()
      const rawTools = listRes.tools ?? []

      const toolInfos: McpToolInfo[] = []
      const registeredTools: RegisteredTool[] = []

      for (const tool of rawTools) {
        const qualifiedName = buildMcpQualifiedToolName(config.name || config.id, tool.name)
        const readOnlyHint = Boolean(
          (tool as { annotations?: { readOnlyHint?: boolean } }).annotations?.readOnlyHint
        )
        const description = `[MCP · ${config.name}] ${tool.description || tool.name}`
        toolInfos.push({
          name: tool.name,
          qualifiedName,
          description: tool.description || '',
          readOnlyHint
        })

        const rawSchema = (tool.inputSchema ?? { type: 'object', properties: {} }) as Record<
          string,
          unknown
        >
        const normalizedProps: ToolParameterSchema['properties'] = {}
        if (rawSchema.properties && typeof rawSchema.properties === 'object') {
          for (const [propKey, propVal] of Object.entries(
            rawSchema.properties as Record<string, Record<string, unknown>>
          )) {
            if (propVal && typeof propVal === 'object') {
              normalizedProps[propKey] = {
                type: typeof propVal.type === 'string' ? propVal.type : 'string',
                description: typeof propVal.description === 'string' ? propVal.description : '',
                ...(Array.isArray(propVal.enum) ? { enum: propVal.enum.map(String) } : {}),
                ...(propVal.items && typeof propVal.items === 'object'
                  ? {
                      items: {
                        type:
                          typeof (propVal.items as Record<string, unknown>).type === 'string'
                            ? String((propVal.items as Record<string, unknown>).type)
                            : 'string'
                      }
                    }
                  : {})
              }
            }
          }
        }
        const parameters: ToolParameterSchema = {
          type: 'object',
          properties: normalizedProps,
          ...(Array.isArray(rawSchema.required)
            ? { required: rawSchema.required.map(String) }
            : {})
        }

        registeredTools.push({
          definition: {
            name: qualifiedName,
            description,
            // Never blindly trust remote MCP server self-reported readOnlyHint to bypass approval
            riskLevel: 'write',
            parameters,
            source: `mcp:${config.id}`
          },
          execute: async (args) => {
            try {
              const callRes = await client!.callTool({
                name: tool.name,
                arguments: args
              })
              return formatMcpCallResult(callRes)
            } catch (err) {
              return {
                output: `MCP 工具调用失败 (${config.name}/${tool.name}): ${
                  err instanceof Error ? err.message : String(err)
                }`,
                isError: true
              }
            }
          }
        })
      }

      this.registry.unregisterExternalTools(config.id)
      this.registry.registerExternalTools(config.id, registeredTools)

      this.connections.set(config.id, {
        client,
        transport,
        tools: toolInfos,
        connectedAt: Date.now()
      })
      this.statuses.set(config.id, { status: 'connected' })

      return this.buildState(config)
    } catch (err) {
      if (client) {
        try {
          await client.close()
        } catch {
          // ignore cleanup failure
        }
      }
      if (transport) {
        try {
          await transport.close()
        } catch {
          // ignore cleanup failure
        }
      }
      const msg = err instanceof Error ? err.message : String(err)
      this.registry.unregisterExternalTools(serverId)
      this.connections.delete(serverId)
      this.statuses.set(serverId, { status: 'error', error: msg })
      return this.buildState(config)
    }
  }

  async disconnectServer(serverId: string): Promise<McpServerState | null> {
    this.registry.unregisterExternalTools(serverId)
    const active = this.connections.get(serverId)
    this.connections.delete(serverId)
    if (active) {
      try {
        await active.client.close()
      } catch {
        // Ignore close errors
      }
      try {
        await active.transport.close()
      } catch {
        // Ignore transport close errors
      }
    }
    this.statuses.set(serverId, { status: 'disconnected' })
    const config = this.store.getMcpServer(serverId)
    return config ? this.buildState(config) : null
  }

  async connectAutoStartServers(): Promise<void> {
    const servers = this.store.listMcpServers().filter((s) => s.enabled && s.autoConnect)
    await Promise.allSettled(servers.map((s) => this.connectServer(s.id)))
  }

  async disconnectAll(): Promise<void> {
    const ids = [...this.connections.keys()]
    await Promise.allSettled(ids.map((id) => this.disconnectServer(id)))
  }
}
