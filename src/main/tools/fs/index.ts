import fs from 'node:fs'
import path from 'node:path'
import type { FileChangeRecord } from '../../../shared/types/agent'
import { resolveWorkspacePath } from '../../agent/permission-guard'
import type { SnapshotManager } from '../../agent/snapshot-manager'
import type { RegisteredTool } from '../registry'

const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'out',
  '.next',
  '.turbo',
  '__pycache__',
  '.venv'
])

function isBinaryBuffer(buf: Buffer): boolean {
  const len = Math.min(buf.length, 4096)
  for (let i = 0; i < len; i++) {
    if (buf[i] === 0) return true
  }
  return false
}

function globToRegExp(pattern: string): RegExp {
  const normalized = pattern.replace(/\\/g, '/')
  const regexStr = normalized.replace(
    /(\*\*\/|\*\*|\*|\?|[.+^${}()|[\]])/g,
    (token) => {
      if (token === '**/') return '(?:.+/)?'
      if (token === '**') return '.*'
      if (token === '*') return '[^/]*'
      if (token === '?') return '[^/]'
      return `\\${token}`
    }
  )
  return new RegExp(`^${regexStr}$`, process.platform === 'win32' ? 'i' : '')
}

function walkFiles(dir: string, root: string, results: string[], maxFiles = 2000): void {
  if (results.length >= maxFiles) return
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    if (results.length >= maxFiles) return
    if (IGNORED_DIRS.has(entry.name)) continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      walkFiles(full, root, results, maxFiles)
    } else if (entry.isFile()) {
      results.push(path.relative(root, full).replace(/\\/g, '/'))
    }
  }
}

export function createFsTools(
  snapshots: SnapshotManager,
  onFileChanged: (change: FileChangeRecord) => void
): RegisteredTool[] {
  return [
    {
      definition: {
        name: 'read_file',
        riskLevel: 'read',
        description:
          '读取本地文件内容（支持指定起始和结束行号，自动附带行号并检测二进制/大文件）。',
        parameters: {
          type: 'object',
          properties: {
            path: { type: 'string', description: '相对于工作区或绝对文件路径' },
            start_line: { type: 'integer', description: '起始行号（从 1 开始，可选）' },
            end_line: { type: 'integer', description: '结束行号（含，可选）' }
          },
          required: ['path']
        }
      },
      execute: async (args, ctx) => {
        const target = String(args.path ?? '')
        if (!target) return { output: '缺少 path 参数', isError: true }
        const { resolvedPath } = resolveWorkspacePath(target, ctx.workspaceRoot)
        if (!fs.existsSync(resolvedPath)) {
          return { output: `文件不存在: ${resolvedPath}`, isError: true }
        }
        const stat = fs.statSync(resolvedPath)
        if (stat.isDirectory()) {
          return { output: `目标路径是目录，请使用 list_dir: ${resolvedPath}`, isError: true }
        }
        const buf = fs.readFileSync(resolvedPath)
        if (isBinaryBuffer(buf)) {
          return { output: `检测到二进制文件 (${stat.size} bytes)，跳过文本读取。`, isError: true }
        }
        const lines = buf.toString('utf8').split(/\r?\n/)
        const start = Math.max(1, Number(args.start_line ?? 1))
        const end = Math.min(lines.length, Number(args.end_line ?? Math.min(lines.length, start + 399)))
        const slice = lines.slice(start - 1, end)
        const numbered = slice.map((line, i) => `${start + i}: ${line}`).join('\n')
        const truncatedNote =
          end < lines.length ? `\n... (共 ${lines.length} 行，已显示 L${start}-L${end})` : ''
        return {
          output: `文件: ${resolvedPath} (L${start}-L${end} / ${lines.length})\n${numbered}${truncatedNote}`,
          metadata: { path: resolvedPath, totalLines: lines.length, start, end }
        }
      }
    },

    {
      definition: {
        name: 'write_file',
        riskLevel: 'write',
        description: '创建新文件或覆写完整文件内容（会自动创建父目录并记录回滚快照）。',
        parameters: {
          type: 'object',
          properties: {
            path: { type: 'string', description: '目标文件路径' },
            content: { type: 'string', description: '完整文件内容' }
          },
          required: ['path', 'content']
        }
      },
      execute: async (args, ctx) => {
        const target = String(args.path ?? '')
        const content = String(args.content ?? '')
        if (!target) return { output: '缺少 path 参数', isError: true }
        const { resolvedPath } = resolveWorkspacePath(target, ctx.workspaceRoot)
        const change = snapshots.captureBeforeChange({
          sessionId: ctx.sessionId,
          turnId: ctx.turnId,
          filePath: resolvedPath,
          workspaceRoot: ctx.workspaceRoot,
          newContent: content
        })
        fs.mkdirSync(path.dirname(resolvedPath), { recursive: true })
        fs.writeFileSync(resolvedPath, content, 'utf8')
        onFileChanged(change)
        return {
          output: `已写入 ${change.relativePath} (+${change.additions} -${change.deletions})`,
          metadata: { change }
        }
      }
    },

    {
      definition: {
        name: 'edit_file',
        riskLevel: 'write',
        description:
          '精确局部替换文件内容：查找唯一的 old_string 并替换为 new_string（可选 replace_all），同时生成 Diff 与回滚快照。',
        parameters: {
          type: 'object',
          properties: {
            path: { type: 'string', description: '目标文件路径' },
            old_string: { type: 'string', description: '待替换的精确原文片段' },
            new_string: { type: 'string', description: '替换后的新片段' },
            replace_all: { type: 'boolean', description: '是否替换全部匹配项（默认 false）' }
          },
          required: ['path', 'old_string', 'new_string']
        }
      },
      execute: async (args, ctx) => {
        const target = String(args.path ?? '')
        const oldStr = String(args.old_string ?? '')
        const newStr = String(args.new_string ?? '')
        const replaceAll = Boolean(args.replace_all)
        if (!target || !oldStr) {
          return { output: '缺少 path 或 old_string 参数', isError: true }
        }
        const { resolvedPath } = resolveWorkspacePath(target, ctx.workspaceRoot)
        if (!fs.existsSync(resolvedPath)) {
          return { output: `文件不存在: ${resolvedPath}`, isError: true }
        }
        const original = fs.readFileSync(resolvedPath, 'utf8')
        // Normalize CRLF for reliable matching if needed, preserving original line ending style
        const hasCrlf = original.includes('\r\n')
        const normalizedOrig = hasCrlf ? original.replace(/\r\n/g, '\n') : original
        const normalizedOld = oldStr.replace(/\r\n/g, '\n')
        const normalizedNew = newStr.replace(/\r\n/g, '\n')

        const occurrences = normalizedOrig.split(normalizedOld).length - 1
        if (occurrences === 0) {
          const hint = (() => {
            const needleLines = normalizedOld
              .split('\n')
              .map((l) => l.trim())
              .filter((l) => l.length >= 4)
            if (needleLines.length === 0) return ''
            const anchor = needleLines[0]
            const fileLines = normalizedOrig.split('\n')
            let bestIdx = fileLines.findIndex((l) => l.includes(anchor))
            if (bestIdx < 0) {
              const token = anchor.split(/\s+/).find((t) => t.length >= 6)
              if (token) bestIdx = fileLines.findIndex((l) => l.includes(token))
            }
            if (bestIdx < 0) return ''
            const start = Math.max(0, bestIdx - 4)
            const end = Math.min(fileLines.length, bestIdx + 5)
            const snippet = fileLines
              .slice(start, end)
              .map((line, i) => `${start + i + 1}: ${line}`)
              .join('\n')
              .slice(0, 600)
            return `\n\n最接近的代码上下文（第 ${start + 1}-${end} 行）：\n${snippet}`
          })()
          return {
            output: `未在 ${resolvedPath} 中找到精确匹配的 old_string，请核对上下文与缩进。${hint}`,
            isError: true
          }
        }
        if (occurrences > 1 && !replaceAll) {
          return {
            output: `在 ${resolvedPath} 中找到 ${occurrences} 处匹配。请补充更多上下文使 old_string 唯一，或设置 replace_all=true。`,
            isError: true
          }
        }

        const updatedNorm = replaceAll
          ? normalizedOrig.split(normalizedOld).join(normalizedNew)
          : normalizedOrig.replace(normalizedOld, () => normalizedNew)
        const updated = hasCrlf ? updatedNorm.replace(/\n/g, '\r\n') : updatedNorm

        const change = snapshots.captureBeforeChange({
          sessionId: ctx.sessionId,
          turnId: ctx.turnId,
          filePath: resolvedPath,
          workspaceRoot: ctx.workspaceRoot,
          newContent: updated
        })
        fs.writeFileSync(resolvedPath, updated, 'utf8')
        onFileChanged(change)

        return {
          output: `已精确更新 ${change.relativePath} (+${change.additions} -${change.deletions})`,
          metadata: { change }
        }
      }
    },

    {
      definition: {
        name: 'delete_file',
        riskLevel: 'delete',
        description: '删除指定本地文件（执行前自动记录回滚快照）。',
        parameters: {
          type: 'object',
          properties: {
            path: { type: 'string', description: '待删除文件路径' }
          },
          required: ['path']
        }
      },
      execute: async (args, ctx) => {
        const target = String(args.path ?? '')
        if (!target) return { output: '缺少 path 参数', isError: true }
        const { resolvedPath } = resolveWorkspacePath(target, ctx.workspaceRoot)
        if (!fs.existsSync(resolvedPath)) {
          return { output: `文件不存在: ${resolvedPath}`, isError: true }
        }
        const change = snapshots.captureBeforeChange({
          sessionId: ctx.sessionId,
          turnId: ctx.turnId,
          filePath: resolvedPath,
          workspaceRoot: ctx.workspaceRoot,
          newContent: null
        })
        fs.unlinkSync(resolvedPath)
        onFileChanged(change)
        return {
          output: `已删除 ${change.relativePath}（可通过快照一键恢复）`,
          metadata: { change }
        }
      }
    },

    {
      definition: {
        name: 'list_dir',
        riskLevel: 'read',
        description: '列出指定目录的子项（自动忽略 node_modules / .git 等噪音目录）。',
        parameters: {
          type: 'object',
          properties: {
            path: { type: 'string', description: '目录路径（默认当前工作区根目录）' }
          }
        }
      },
      execute: async (args, ctx) => {
        const target = String(args.path ?? '.')
        const { resolvedPath } = resolveWorkspacePath(target, ctx.workspaceRoot)
        if (!fs.existsSync(resolvedPath)) {
          return { output: `目录不存在: ${resolvedPath}`, isError: true }
        }
        const entries = fs
          .readdirSync(resolvedPath, { withFileTypes: true })
          .filter((e) => !IGNORED_DIRS.has(e.name))
          .sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name))
        const formatted = entries
          .map((e) => `${e.isDirectory() ? '[DIR] ' : '[FILE]'} ${e.name}`)
          .join('\n')
        return { output: formatted || '(空目录)' }
      }
    },

    {
      definition: {
        name: 'glob_files',
        riskLevel: 'read',
        description: '按 Glob 模式搜索工作区匹配的文件路径（例如 src/**/*.ts）。',
        parameters: {
          type: 'object',
          properties: {
            pattern: { type: 'string', description: 'Glob 匹配模式' },
            path: { type: 'string', description: '搜索根目录（默认当前工作区）' }
          },
          required: ['pattern']
        }
      },
      execute: async (args, ctx) => {
        const pattern = String(args.pattern ?? '**/*')
        const base = ctx.workspaceRoot
          ? resolveWorkspacePath(String(args.path ?? '.'), ctx.workspaceRoot).resolvedPath
          : process.cwd()
        const allFiles: string[] = []
        walkFiles(base, base, allFiles)
        const re = globToRegExp(pattern)
        const matched = allFiles.filter((f) => re.test(f)).slice(0, 200)
        return {
          output: matched.length > 0 ? matched.join('\n') : `未找到匹配 ${pattern} 的文件`
        }
      }
    },

    {
      definition: {
        name: 'grep_search',
        riskLevel: 'read',
        description: '在工作区文本文件中搜索指定字符串或正则表达式匹配行。',
        parameters: {
          type: 'object',
          properties: {
            query: { type: 'string', description: '搜索关键字或正则' },
            path: { type: 'string', description: '搜索子目录或文件（默认当前工作区）' },
            is_regex: { type: 'boolean', description: '是否作为正则表达式解析（默认 false）' }
          },
          required: ['query']
        }
      },
      execute: async (args, ctx) => {
        const query = String(args.query ?? '')
        if (!query) return { output: '缺少 query 参数', isError: true }
        const base = ctx.workspaceRoot
          ? resolveWorkspacePath(String(args.path ?? '.'), ctx.workspaceRoot).resolvedPath
          : process.cwd()

        const re = args.is_regex ? new RegExp(query, 'i') : null
        const queryLower = query.toLowerCase()
        const matches: string[] = []

        const searchFile = (absFile: string, displayRel: string): void => {
          if (matches.length >= 120) return
          try {
            const stat = fs.statSync(absFile)
            if (stat.size > 512 * 1024) return
            const buf = fs.readFileSync(absFile)
            if (isBinaryBuffer(buf)) return
            const lines = buf.toString('utf8').split(/\r?\n/)
            for (let i = 0; i < lines.length; i++) {
              const hit = re ? re.test(lines[i]) : lines[i].toLowerCase().includes(queryLower)
              if (hit) {
                matches.push(`${displayRel}:${i + 1}: ${lines[i].trim().slice(0, 180)}`)
                if (matches.length >= 120) break
              }
            }
          } catch {
            // ignore unreadable files
          }
        }

        if (fs.existsSync(base) && fs.statSync(base).isFile()) {
          searchFile(base, path.basename(base))
        } else {
          const allFiles: string[] = []
          walkFiles(base, base, allFiles)
          for (const rel of allFiles) {
            searchFile(path.join(base, rel), rel)
            if (matches.length >= 120) break
          }
        }

        return {
          output: matches.length > 0 ? matches.join('\n') : `未找到包含 "${query}" 的内容`
        }
      }
    }
  ]
}
