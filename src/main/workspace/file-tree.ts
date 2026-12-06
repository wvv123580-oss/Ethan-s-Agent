import fs from 'node:fs'
import path from 'node:path'
import type { WorkspaceFileEntry } from '../../shared/types/workspace'

const IGNORED_TREE_DIRS = new Set(['node_modules', '.git', 'dist', 'out', '.next', '.venv'])

export function buildFileTree(dir: string, root: string, depth = 0): WorkspaceFileEntry[] {
  if (depth > 3) return []
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return []
  }
  const sorted = entries
    .filter((e) => !IGNORED_TREE_DIRS.has(e.name))
    .sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name))
    .slice(0, 120)

  return sorted.map((e) => {
    const fullPath = path.join(dir, e.name)
    const relativePath = path.relative(root, fullPath).replace(/\\/g, '/')
    if (e.isDirectory()) {
      return {
        name: e.name,
        relativePath,
        fullPath,
        isDirectory: true,
        children: buildFileTree(fullPath, root, depth + 1)
      }
    }
    return {
      name: e.name,
      relativePath,
      fullPath,
      isDirectory: false
    }
  })
}

export function searchRelativeFiles(
  dir: string,
  root: string,
  query: string,
  out: string[],
  max = 30,
  depth = 0
): void {
  if (out.length >= max || depth > 8) return
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  const q = query.toLowerCase()
  for (const e of entries) {
    if (out.length >= max) return
    if (IGNORED_TREE_DIRS.has(e.name) || e.isSymbolicLink()) continue
    const full = path.join(dir, e.name)
    if (e.isDirectory()) {
      searchRelativeFiles(full, root, query, out, max, depth + 1)
    } else if (e.isFile()) {
      const rel = path.relative(root, full).replace(/\\/g, '/')
      if (!q || rel.toLowerCase().includes(q)) {
        out.push(rel)
      }
    }
  }
}

