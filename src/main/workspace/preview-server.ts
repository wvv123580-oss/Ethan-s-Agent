import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ico': 'image/x-icon',
  '.wasm': 'application/wasm'
}

/** Loopback-only static files with an unguessable path and realpath confinement. No app bridge. */
export class WorkspacePreviewServer {
  private roots = new Map<string, string>()
  private server: http.Server | null = null
  private starting: Promise<number> | null = null

  private start(): Promise<number> {
    if (this.starting) return this.starting
    this.server = http.createServer(async (req, res) => {
      try {
        if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return }
        const pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname)
        const [, token, ...segments] = pathname.split('/')
        const root = this.roots.get(token)
        if (!root) { res.writeHead(404).end(); return }
        const target = await fs.promises.realpath(path.resolve(root, segments.join('/')))
        const rel = path.relative(root, target)
        if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) { res.writeHead(403).end(); return }
        if (rel.split(path.sep).some(part => part.startsWith('.')) || !MIME[path.extname(target).toLowerCase()]) { res.writeHead(403).end(); return }
        const stat = await fs.promises.stat(target)
        if (!stat.isFile()) { res.writeHead(404).end(); return }
        res.writeHead(200, {
          'Content-Type': MIME[path.extname(target).toLowerCase()] ?? 'application/octet-stream',
          'Content-Length': stat.size,
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
          'Referrer-Policy': 'no-referrer'
        })
        if (req.method === 'HEAD') { res.end(); return }
        const stream = fs.createReadStream(target)
        stream.on('error', () => res.destroy())
        res.on('close', () => stream.destroy())
        stream.pipe(res)
      } catch { if (!res.headersSent) res.writeHead(404); res.end() }
    })
    this.starting = new Promise((resolve, reject) => {
      this.server!.once('error', reject)
      this.server!.listen(0, '127.0.0.1', () => {
        resolve((this.server!.address() as { port: number }).port)
      })
    })
    return this.starting
  }

  async urlForFile(rootPath: string, filePath: string): Promise<string> {
    const root = await fs.promises.realpath(rootPath)
    const target = await fs.promises.realpath(filePath)
    const relative = path.relative(root, target)
    if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) throw new Error('预览路径超出工作区')
    let token = [...this.roots].find(([, value]) => value === root)?.[0]
    if (!token) {
      token = crypto.randomBytes(24).toString('hex')
      if (this.roots.size >= 32) this.roots.delete(this.roots.keys().next().value!)
      this.roots.set(token, root)
    }
    const port = await this.start()
    return `http://127.0.0.1:${port}/${token}/${relative.split(path.sep).map(encodeURIComponent).join('/')}`
  }

  close(): void {
    this.server?.closeAllConnections()
    this.server?.close()
    this.server = null
    this.starting = null
    this.roots.clear()
  }
}
