import crypto from 'node:crypto'
import { Readability } from '@mozilla/readability'
import { parseHTML } from 'linkedom'
import TurndownService from 'turndown'
import type { WebPreviewRecord } from '../../../shared/types/agent'
import type { RegisteredTool } from '../registry'

const turndown = new TurndownService({
  headingStyle: 'atx',
  codeBlockStyle: 'fenced'
})

export function htmlToReadableMarkdown(
  html: string,
  url: string
): { title: string; markdown: string; textLength: number } {
  const { document } = parseHTML(html)
  const reader = new Readability(document as unknown as Document)
  const article = reader.parse()

  if (article && article.content) {
    const md = turndown.turndown(article.content).trim()
    return {
      title: article.title || document.title || url,
      markdown: md,
      textLength: (article.textContent ?? '').trim().length
    }
  }

  const bodyHtml = document.body?.innerHTML || html
  const fallbackMd = turndown.turndown(bodyHtml).trim()
  const rawText = (document.body?.textContent ?? '').trim()
  return {
    title: document.title || url,
    markdown: fallbackMd,
    textLength: rawText.length
  }
}

export function looksLikeThinSpaShell(html: string, extractedTextLength: number): boolean {
  if (extractedTextLength >= 250) return false
  const lower = html.toLowerCase()
  return (
    lower.includes('id="__next"') ||
    lower.includes('id="root"') ||
    lower.includes('id="app"') ||
    lower.includes('enable javascript') ||
    extractedTextLength < 120
  )
}

async function fetchRenderedHtmlWithElectron(url: string, timeoutMs = 12000): Promise<string | null> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const electron = require('electron') as {
      BrowserWindow?: new (opts: Record<string, unknown>) => {
        loadURL: (u: string) => Promise<void>
        webContents: {
          setAudioMuted: (m: boolean) => void
          setWindowOpenHandler: (fn: () => { action: 'deny' }) => void
          executeJavaScript: (code: string) => Promise<string>
        }
        destroy: () => void
      }
    }
    if (!electron?.BrowserWindow) return null

    const win = new electron.BrowserWindow({
      show: false,
      width: 1280,
      height: 800,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        javascript: true
      }
    })
    win.webContents.setAudioMuted(true)
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))

    try {
      await Promise.race([
        win.loadURL(url),
        new Promise<void>((_, reject) =>
          setTimeout(() => reject(new Error('Electron render timeout')), timeoutMs)
        )
      ])
      // Small settle delay for client hydration
      await new Promise((r) => setTimeout(r, 900))
      const rendered = await win.webContents.executeJavaScript(
        'document.documentElement.outerHTML'
      )
      return typeof rendered === 'string' ? rendered : null
    } finally {
      win.destroy()
    }
  } catch {
    return null
  }
}

export function createWebFetchTool(): RegisteredTool {
  return {
    definition: {
      name: 'web_fetch',
      riskLevel: 'network',
      description:
        '抓取并提取指定网页的正文为干净 Markdown（优先轻量 HTTP 解析，若遇 JS 动态渲染页面自动降级到隐藏浏览器窗口提取）。',
      parameters: {
        type: 'object',
        properties: {
          url: { type: 'string', description: '目标网页 URL (http/https)' }
        },
        required: ['url']
      }
    },
    execute: async (args, ctx) => {
      const url = String(args.url ?? '').trim()
      if (!/^https?:\/\//i.test(url)) {
        return { output: '仅支持 http:// 或 https:// 协议的网页地址', isError: true }
      }

      try {
        const res = await fetch(url, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
          },
          signal: ctx.signal
        })
        if (!res.ok) {
          return { output: `网页抓取失败: HTTP ${res.status}`, isError: true }
        }
        const html = await res.text()
        let parsed = htmlToReadableMarkdown(html, url)
        let fetchedVia: WebPreviewRecord['fetchedVia'] = 'http'

        if (looksLikeThinSpaShell(html, parsed.textLength)) {
          const rendered = await fetchRenderedHtmlWithElectron(url)
          if (rendered) {
            const secondPass = htmlToReadableMarkdown(rendered, url)
            if (secondPass.textLength > parsed.textLength) {
              parsed = secondPass
              fetchedVia = 'electron-window'
            }
          }
        }

        const clipped =
          parsed.markdown.length > 16000
            ? `${parsed.markdown.slice(0, 16000)}\n\n...(正文已截断，共 ${parsed.markdown.length} 字符)`
            : parsed.markdown

        const domain = new URL(url).hostname
        const preview: WebPreviewRecord = {
          id: `web_${crypto.randomUUID().slice(0, 8)}`,
          url,
          domain,
          title: parsed.title,
          markdown: clipped,
          fetchedVia,
          fetchedAt: Date.now()
        }
        ctx.emitWebPreview(preview)

        return {
          output: `# ${parsed.title}\n来源: ${url} (${fetchedVia})\n\n${clipped}`,
          metadata: { preview }
        }
      } catch (err) {
        return {
          output: `抓取网页失败: ${err instanceof Error ? err.message : String(err)}`,
          isError: true
        }
      }
    }
  }
}
