export function parseCommandArguments(text: string): string[] {
  const clean = text.trim()
  if (!clean) return []
  if (clean.startsWith('[')) {
    const parsed: unknown = JSON.parse(clean)
    if (!Array.isArray(parsed) || parsed.some(value => typeof value !== 'string')) throw new Error('命令参数必须是字符串 JSON 数组')
    return parsed
  }
  if (/["']/.test(clean)) throw new Error('带引号或空格的参数请使用 JSON 数组，例如 ["C:\\work folder"]')
  return clean.split(/\s+/)
}
