export interface QuestionGuideOption {
  key: string
  label: string
  recommended: boolean
}

export interface ParsedQuestionGuide {
  question: string
  options: QuestionGuideOption[]
  multiSelect: boolean
}

const OPTION_LINE_RE =
  /^\s*(?:[-*•]\s*)?(?:\[(\d+|[A-Za-z])\]|(\d+|[A-Za-z])[.)、]|（(\d+)）|\((\d+)\))\s+(.+)$/

const QUESTION_CUE_RE =
  /[?？]|请选择|你希望|你倾向|你更|是否|如何|哪一|哪些|确认|选哪|打算|需要哪/i

const MULTI_SELECT_RE = /多选|可多选|select\s+all|multiple\s+choice/i

const RECOMMENDED_RE = /\(\s*recommended\s*\)|（\s*推荐\s*）|\[\s*推荐\s*\]|【\s*推荐\s*】/i

/**
 * Extracts a structured choice prompt from the tail of an assistant message so the UI
 * can display an interactive bottom guide popup across all 3 engines (ACP & custom API).
 */
export function extractQuestionGuide(text: string): ParsedQuestionGuide | null {
  const normalized = text.replace(/\r\n/g, '\n').trim()
  if (!normalized) return null

  const lines = normalized.split('\n')

  // Find the last contiguous block of option lines near the end of the message
  let blockEnd = -1
  for (let i = lines.length - 1; i >= Math.max(0, lines.length - 20); i--) {
    const trimmed = lines[i].trim()
    if (!trimmed) continue
    if (OPTION_LINE_RE.test(trimmed)) {
      blockEnd = i
      break
    }
    // Allow at most 2 short trailing hint lines after the option list
    if (lines.length - 1 - i > 3) break
  }
  if (blockEnd === -1) return null

  let blockStart = blockEnd
  const rawOptions: Array<{ key: string; rawLabel: string }> = []
  for (let i = blockEnd; i >= 0; i--) {
    const trimmed = lines[i].trim()
    if (!trimmed) break
    const m = OPTION_LINE_RE.exec(trimmed)
    if (!m) break
    blockStart = i
    const key = m[1] || m[2] || m[3] || m[4] || String(rawOptions.length + 1)
    const rawLabel = m[5].trim()
    rawOptions.unshift({ key, rawLabel })
  }

  if (rawOptions.length < 2 || rawOptions.length > 8) return null

  // Collect up to 3 non-empty lines preceding the option list to verify it is actually a question
  const contextLines: string[] = []
  for (let i = blockStart - 1; i >= 0 && contextLines.length < 3; i--) {
    const t = lines[i].trim()
    if (!t) continue
    if (t.startsWith('```')) break
    contextLines.unshift(t)
  }
  const trailingLines = lines
    .slice(blockEnd + 1)
    .map((l) => l.trim())
    .filter(Boolean)

  const combinedPrompt = [...contextLines, ...trailingLines].join(' ')
  if (!QUESTION_CUE_RE.test(combinedPrompt)) {
    return null
  }

  const questionLine =
    [...contextLines].reverse().find((l) => QUESTION_CUE_RE.test(l)) ??
    contextLines[contextLines.length - 1] ??
    '请选择下一步方向：'

  const cleanQuestion = questionLine
    .replace(/^#+\s*/, '')
    .replace(/^\*\*|\*\*$/g, '')
    .trim()

  const options: QuestionGuideOption[] = rawOptions.map((item) => {
    const recommended = RECOMMENDED_RE.test(item.rawLabel)
    const label = item.rawLabel.replace(RECOMMENDED_RE, '').trim()
    return {
      key: item.key,
      label: label || item.rawLabel,
      recommended
    }
  })

  return {
    question: cleanQuestion,
    options,
    multiSelect: MULTI_SELECT_RE.test(combinedPrompt)
  }
}
