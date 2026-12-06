import type { AcpSlashCommand } from '../../shared/types/acp'

interface SlashToken {
  from: number
  to: number
  query: string
}

export function slashAtCaret(text: string, caret: number): SlashToken | null {
  const match = /(?:^|\s)\/([^/\s]*)$/.exec(text.slice(0, caret))
  if (!match) return null
  const rest = /^[^\s/]*/.exec(text.slice(caret))?.[0] ?? ''
  return { from: caret - match[1].length - 1, to: caret + rest.length, query: match[1] }
}

export function applySlashSelection(text: string, caret: number, command?: string, standalone = false): string {
  const token = slashAtCaret(text, caret)
  const remaining = token ? text.slice(0, token.from) + text.slice(token.to) : text
  if (!command) return remaining
  const prefix = `/${command.replace(/^\/+/, '')}`
  return standalone ? [prefix, remaining.trim()].filter(Boolean).join('\n') : `${prefix} ${remaining.trim()}`
}

export function standaloneSlash(text: string, commands: AcpSlashCommand[], allowUnadvertisedPlan: boolean) {
  const match = /^\/([\w-]+)(?:\s+([\s\S]*)|([^\x00-\x7f][\s\S]*))?$/.exec(text.trim())
  if (!match) return null
  const name = match[1].toLowerCase()
  const remainingText = (match[2] ?? match[3] ?? '').trim()
  const command = commands.find((item) => item.name.toLowerCase() === name)
  // Some runtimes announce their commands only after the first prompt.
  const reservedPlan = allowUnadvertisedPlan && name === 'plan'
  if (!reservedPlan && (command ? command.acceptsArguments : true)) return null
  return { command: `/${command?.name ?? name}`, remainingText }
}
