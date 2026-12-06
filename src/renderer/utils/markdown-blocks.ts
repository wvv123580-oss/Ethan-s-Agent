/**
 * Splits markdown into fence-safe top-level blocks separated by blank lines.
 * Never splits inside an open fenced code block (``` or ~~~), preventing flicker
 * while allowing completed prefix blocks to stay memoized during streaming.
 */
export function splitMarkdownBlocks(markdown: string): string[] {
  if (!markdown) return []
  const lines = markdown.split('\n')
  const blocks: string[] = []
  let current: string[] = []
  let inFence = false
  let fenceChar = ''
  let fenceLen = 0

  for (const line of lines) {
    const trimmed = line.trimStart()
    const fenceMatch = /^(`{3,}|~{3,})/.exec(trimmed)
    if (fenceMatch) {
      const marker = fenceMatch[1]
      if (!inFence) {
        inFence = true
        fenceChar = marker[0]
        fenceLen = marker.length
      } else if (
        marker[0] === fenceChar &&
        marker.length >= fenceLen &&
        trimmed.slice(marker.length).trim() === ''
      ) {
        inFence = false
        fenceChar = ''
        fenceLen = 0
      }
      current.push(line)
      continue
    }

    if (!inFence && line.trim() === '') {
      if (current.length > 0) {
        blocks.push(current.join('\n'))
        current = []
      }
      continue
    }

    current.push(line)
  }

  if (current.length > 0) {
    blocks.push(current.join('\n'))
  }

  return blocks
}
