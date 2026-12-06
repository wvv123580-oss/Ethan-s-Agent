export const PREVIEWABLE_IMAGE_EXTS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.ico', '.svg'
])

export const PREVIEWABLE_TEXT_EXTS = new Set([
  '.html', '.htm', '.md', '.markdown', '.txt', '.log', '.csv', '.json', '.jsonc',
  '.yaml', '.yml', '.toml', '.ini', '.env', '.xml', '.css', '.scss', '.less',
  '.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx', '.mts', '.cts', '.py', '.rb',
  '.go', '.rs', '.java', '.kt', '.c', '.h', '.cpp', '.hpp', '.cs', '.php',
  '.sh', '.bash', '.zsh', '.ps1', '.sql', '.graphql', '.vue', '.svelte', '.dockerfile'
])

export function isPreviewableFilePath(filePath: string): boolean {
  const clean = filePath.split('#')[0].split('?')[0].trim().toLowerCase()
  const base = clean.split(/[\\/]/).pop() || ''
  if (!base) return false
  if (base === 'dockerfile' || base === 'makefile' || base === 'license' || base === 'readme') {
    return true
  }
  const dot = base.lastIndexOf('.')
  if (dot < 0) return false
  const ext = base.slice(dot)
  return PREVIEWABLE_IMAGE_EXTS.has(ext) || PREVIEWABLE_TEXT_EXTS.has(ext)
}
