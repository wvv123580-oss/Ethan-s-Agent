import type { AcpConfigChoice, AcpConfigOption, AcpSlashCommand } from '../../shared/types/acp'
import type { McpServerConfig } from '../../shared/types/mcp'
import type { NormalizedMessage } from '../../shared/types/provider'

export function buildAcpMcpServers(
  servers: McpServerConfig[],
  capabilities?: { http?: boolean; sse?: boolean }
): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = []
  for (const srv of servers) {
    if (!srv.enabled) continue
    if (srv.transport === 'stdio' && srv.command) {
      out.push({
        name: srv.name,
        command: srv.command,
        args: srv.args ?? [],
        env: Object.entries(srv.env ?? {}).map(([name, value]) => ({ name, value }))
      })
    } else if (srv.transport === 'sse' && srv.url && capabilities?.sse !== false) {
      out.push({
        type: 'sse',
        name: srv.name,
        url: srv.url,
        headers: Object.entries(srv.headers ?? {}).map(([name, value]) => ({ name, value }))
      })
    } else if (srv.transport === 'streamable-http' && srv.url && capabilities?.http !== false) {
      out.push({
        type: 'http',
        name: srv.name,
        url: srv.url,
        headers: Object.entries(srv.headers ?? {}).map(([name, value]) => ({ name, value }))
      })
    }
  }
  return out
}

export function parseAcpConfigOptions(raw: unknown): AcpConfigOption[] {
  if (!Array.isArray(raw)) return []
  const result: AcpConfigOption[] = []
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue
    const obj = entry as Record<string, unknown>
    const id = typeof obj.id === 'string' ? obj.id : ''
    if (!id) continue
    const name = typeof obj.name === 'string' ? obj.name : id
    const category =
      typeof obj.category === 'string'
        ? obj.category
        : id === 'model'
          ? 'model'
          : id.includes('thought') || id.includes('reasoning') || id.includes('effort')
            ? 'thought_level'
            : undefined
    const currentValue = typeof obj.currentValue === 'string' ? obj.currentValue : ''

    const choices: AcpConfigChoice[] = []
    if (Array.isArray(obj.options)) {
      for (const opt of obj.options) {
        if (!opt || typeof opt !== 'object') continue
        const o = opt as Record<string, unknown>
        if (Array.isArray(o.options)) {
          for (const sub of o.options) {
            if (sub && typeof sub === 'object') {
              const so = sub as Record<string, unknown>
              if (typeof so.value === 'string') {
                choices.push({
                  value: so.value,
                  name: typeof so.name === 'string' ? so.name : so.value,
                  description: typeof so.description === 'string' ? so.description : undefined
                })
              }
            }
          }
        } else if (typeof o.value === 'string') {
          choices.push({
            value: o.value,
            name: typeof o.name === 'string' ? o.name : o.value,
            description: typeof o.description === 'string' ? o.description : undefined
          })
        }
      }
    }

    result.push({
      id,
      name,
      category,
      description: typeof obj.description === 'string' ? obj.description : undefined,
      currentValue,
      options: choices
    })
  }
  return result
}

export function parseAcpAvailableCommands(raw: unknown): AcpSlashCommand[] {
  if (!Array.isArray(raw)) return []
  const out: AcpSlashCommand[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const obj = item as Record<string, unknown>
    const name = typeof obj.name === 'string' ? obj.name.trim().replace(/^\/+/, '') : ''
    if (!name || /\s/.test(name) || seen.has(name.toLowerCase())) continue
    seen.add(name.toLowerCase())
    const inputObj =
      obj.input && typeof obj.input === 'object'
        ? (obj.input as Record<string, unknown>)
        : undefined
    out.push({
      name,
      acceptsArguments: inputObj !== undefined,
      description: typeof obj.description === 'string' ? obj.description : undefined,
      inputHint: typeof inputObj?.hint === 'string' ? inputObj.hint : undefined
    })
  }
  return out
}

export function buildAcpHistoryRecoveryPrompt(
  messages: NormalizedMessage[],
  excludeMessageId?: string,
  maxChars = 24000
): string {
  const entries: string[] = []
  const initialRequests: string[] = []
  for (const msg of messages) {
    if (excludeMessageId && msg.id === excludeMessageId) continue
    if (msg.role === 'user') {
      const parts: string[] = []
      let hasOnlyToolResults = true
      for (const b of msg.blocks) {
        if (b.type === 'text' && b.text.trim()) {
          hasOnlyToolResults = false
          parts.push(b.text.trim())
        } else if (b.type === 'image') {
          hasOnlyToolResults = false
          parts.push(`[图片附件: ${b.name ?? b.mimeType}]`)
        } else if (b.type === 'tool_result') {
          const snippet = b.output.trim()
          if (snippet) {
            const clipped = snippet.length > 320 ? `${snippet.slice(0, 320)}…` : snippet
            parts.push(`[工具结果 ${b.name}${b.isError ? ' (失败)' : ''}]: ${clipped}`)
          }
        }
      }
      if (parts.length > 0) {
        const entry = `${hasOnlyToolResults ? '工具反馈' : '用户'}: ${parts.join('\n')}`
        entries.push(entry)
        if (!hasOnlyToolResults && initialRequests.length < 3) initialRequests.push(entry)
      }
    } else if (msg.role === 'assistant') {
      const parts: string[] = []
      for (const b of msg.blocks) {
        if (b.type === 'text' && b.text.trim()) {
          parts.push(b.text.trim())
        } else if (b.type === 'tool_call') {
          parts.push(`[调用工具: ${b.name}]`)
        }
      }
      if (parts.length > 0) {
        entries.push(`助手: ${parts.join('\n')}`)
      }
    }
  }

  if (entries.length === 0) return ''

  const selected: string[] = []
  const anchors = initialRequests.map((entry) => entry.slice(0, Math.floor(maxChars / 18)))
  const anchorBudget = anchors.reduce((sum, entry) => sum + entry.length + 2, 0)
  const recentBudget = Math.max(1, maxChars - anchorBudget)
  let usedChars = 0
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i]
    const nextSize = usedChars + entry.length + 2
    if (selected.length > 0 && nextSize > recentBudget) {
      break
    }
    selected.unshift(
      entry.length > recentBudget
        ? `${entry.slice(0, Math.floor(recentBudget / 2))}\n[…省略…]\n${entry.slice(-Math.ceil(recentBudget / 2))}`
        : entry
    )
    usedChars += entry.length + 2
  }

  const omittedCount = entries.length - selected.length
  const header =
    omittedCount > 0
      ? `[此前有 ${omittedCount} 条更早的对话已省略，以下保留最近 ${selected.length} 条上下文]\n\n`
      : ''

  const initial =
    omittedCount > 0 && anchors.length ? `早期目标（后续决定优先）：\n${anchors.join('\n\n')}\n\n` : ''
  return `<conversation_history>\n以下是重建会话时恢复的本地记录。延续既有任务，以本轮请求和后续决定为准。\n\n${initial}${header}${selected.join('\n\n')}\n</conversation_history>`
}

export function buildAcpContinuityHint(
  messages: NormalizedMessage[],
  currentUserMessageId?: string
): string {
  const prior = messages.filter(
    (message) =>
      message.id !== currentUserMessageId &&
      !message.blocks.some((block) => block.type === 'tool_result')
  )
  const userTurns = prior.filter((message) => message.role === 'user')
  if (userTurns.length < 10) return ''
  const entries = [...userTurns.slice(0, 2), ...prior.slice(-3)]
    .map((message) => {
      const text = message.blocks
        .filter((block) => block.type === 'text')
        .map((block) => block.text)
        .join('\n')
        .trim()
        .slice(0, 300)
      return text ? `${message.role === 'user' ? '用户' : '助手'}：${text}` : ''
    })
    .filter(Boolean)
  return entries.length
    ? `<conversation_reference>\n本地保存的早期目标和最近进展供衔接。以最新指示为准。\n${entries.join('\n')}\n</conversation_reference>`
    : ''
}
