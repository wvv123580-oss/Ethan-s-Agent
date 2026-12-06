import fs from 'node:fs'
import path from 'node:path'
import mammoth from 'mammoth'
import { extractText } from 'unpdf'
import * as XLSX from 'xlsx'
import { resolveWorkspacePath } from '../../agent/permission-guard'
import type { RegisteredTool } from '../registry'

function rowsToMarkdownTable(rows: unknown[][]): string {
  const nonEmpty = rows.filter((r) => r.some((cell) => String(cell ?? '').trim() !== ''))
  if (nonEmpty.length === 0) return '(空表)'
  const maxCols = Math.min(20, Math.max(...nonEmpty.map((r) => r.length)))
  const norm = (row: unknown[]): string[] =>
    Array.from({ length: maxCols }, (_, i) =>
      String(row[i] ?? '')
        .replace(/\|/g, '\\|')
        .replace(/\r?\n/g, ' ')
        .trim()
    )

  const header = norm(nonEmpty[0])
  const sep = header.map(() => '---')
  const body = nonEmpty.slice(1, 201).map((r) => `| ${norm(r).join(' | ')} |`)
  const truncated =
    nonEmpty.length > 201 ? `\n\n*(表格共 ${nonEmpty.length - 1} 行数据，已截取前 200 行)*` : ''
  return [`| ${header.join(' | ')} |`, `| ${sep.join(' | ')} |`, ...body].join('\n') + truncated
}

export async function parseDocumentBuffer(
  ext: string,
  buffer: Buffer
): Promise<{ text: string; format: string }> {
  const lower = ext.toLowerCase()

  if (lower === '.pdf') {
    const res = await extractText(new Uint8Array(buffer), { mergePages: false })
    const pages = Array.isArray(res.text) ? res.text : [String(res.text ?? '')]
    const formatted = pages
      .map((p, idx) => `## Page ${idx + 1}\n${p.trim()}`)
      .join('\n\n')
    return { text: formatted || '(PDF 未提取到文本，可能是纯扫描图片)', format: 'PDF' }
  }

  if (lower === '.docx') {
    const res = await mammoth.extractRawText({ buffer })
    return { text: res.value.trim() || '(DOCX 文档为空)', format: 'DOCX' }
  }

  if (lower === '.xlsx' || lower === '.xls' || lower === '.csv') {
    const wb = XLSX.read(buffer, { type: 'buffer' })
    const sections: string[] = []
    for (const sheetName of wb.SheetNames.slice(0, 10)) {
      const sheet = wb.Sheets[sheetName]
      const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' })
      sections.push(`## Sheet: ${sheetName}\n\n${rowsToMarkdownTable(rows)}`)
    }
    return { text: sections.join('\n\n') || '(电子表格为空)', format: lower.slice(1).toUpperCase() }
  }

  if (lower === '.txt' || lower === '.md' || lower === '.json' || lower === '.log') {
    return { text: buffer.toString('utf8'), format: lower.slice(1).toUpperCase() }
  }

  throw new Error(`暂不支持解析该文档格式: ${ext}（支持 PDF / DOCX / XLSX / XLS / CSV / TXT / MD）`)
}

export function createDocumentTools(): RegisteredTool[] {
  return [
    {
      definition: {
        name: 'read_document',
        riskLevel: 'read',
        description:
          '解析本地办公文档（PDF / Word .docx / Excel .xlsx/.xls / CSV）并输出结构化 Markdown 文本与表格，便于直接分析与总结。',
        parameters: {
          type: 'object',
          properties: {
            path: { type: 'string', description: '文档文件路径（相对工作区或绝对路径）' },
            max_chars: { type: 'integer', description: '最大返回字符数（默认 24000）' }
          },
          required: ['path']
        }
      },
      execute: async (args, ctx) => {
        const target = String(args.path ?? '').trim()
        if (!target) return { output: '缺少 path 参数', isError: true }
        const maxChars = Math.min(60000, Math.max(1000, Number(args.max_chars ?? 24000)))
        const { resolvedPath } = resolveWorkspacePath(target, ctx.workspaceRoot)
        if (!fs.existsSync(resolvedPath)) {
          return { output: `文档不存在: ${resolvedPath}`, isError: true }
        }

        const ext = path.extname(resolvedPath)
        try {
          const buf = fs.readFileSync(resolvedPath)
          const parsed = await parseDocumentBuffer(ext, buf)
          const clipped =
            parsed.text.length > maxChars
              ? `${parsed.text.slice(0, maxChars)}\n\n...(文档内容已截断，总计 ${parsed.text.length} 字符)`
              : parsed.text
          return {
            output: `# 文档解析: ${path.basename(resolvedPath)} (${parsed.format})\n\n${clipped}`,
            metadata: { path: resolvedPath, format: parsed.format, length: parsed.text.length }
          }
        } catch (err) {
          return {
            output: `解析文档失败: ${err instanceof Error ? err.message : String(err)}`,
            isError: true
          }
        }
      }
    }
  ]
}
