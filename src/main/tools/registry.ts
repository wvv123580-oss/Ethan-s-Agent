import type {
  ToolDefinition,
  ToolExecutionContext,
  ToolExecutionResult
} from '../../shared/types/tool'

export interface RegisteredTool {
  definition: ToolDefinition
  confirmInAskMode?: string
  maxCallsPerTurn?: number
  execute: (
    args: Record<string, unknown>,
    ctx: ToolExecutionContext
  ) => Promise<ToolExecutionResult>
}

/**
 * Unified ToolRegistry supporting built-in tools and future MCP server tool
 * registration slots (v1.5).
 */
export class ToolRegistry {
  private tools = new Map<string, RegisteredTool>()

  register(tool: RegisteredTool): void {
    this.tools.set(tool.definition.name, {
      ...tool,
      definition: {
        ...tool.definition,
        source: tool.definition.source ?? 'builtin'
      }
    })
  }

  registerMany(tools: RegisteredTool[]): void {
    for (const t of tools) this.register(t)
  }

  // v1.5 MCP extension slot
  registerExternalTools(serverId: string, tools: RegisteredTool[]): void {
    for (const t of tools) {
      this.register({
        ...t,
        definition: {
          ...t.definition,
          source: `mcp:${serverId}`
        }
      })
    }
  }

  unregisterExternalTools(serverId: string): void {
    const prefix = `mcp:${serverId}`
    for (const [name, tool] of this.tools.entries()) {
      if (tool.definition.source === prefix) {
        this.tools.delete(name)
      }
    }
  }

  get(name: string): RegisteredTool | undefined {
    return this.tools.get(name)
  }

  listDefinitions(): ToolDefinition[] {
    return [...this.tools.values()]
      .map((t) => t.definition)
      .sort((a, b) => a.name.localeCompare(b.name))
  }
}
