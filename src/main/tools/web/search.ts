import type { SearchEngineConfig } from '../../../shared/types/provider'
import type { SecretVault } from '../../storage/secret-vault'
import type { AppStore } from '../../storage/store'
import type { RegisteredTool } from '../registry'

export interface SearchResultItem {
  title: string
  url: string
  snippet: string
  engine: string
}

async function searchTavily(query: string, apiKey: string, maxResults: number): Promise<SearchResultItem[]> {
  const res = await fetch('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      api_key: apiKey,
      query,
      max_results: maxResults,
      search_depth: 'basic'
    })
  })
  if (!res.ok) throw new Error(`Tavily HTTP ${res.status}`)
  const data = (await res.json()) as {
    results?: Array<{ title: string; url: string; content: string }>
  }
  return (data.results ?? []).map((r) => ({
    title: r.title,
    url: r.url,
    snippet: r.content,
    engine: 'Tavily'
  }))
}

async function searchBocha(query: string, apiKey: string, maxResults: number): Promise<SearchResultItem[]> {
  const res = await fetch('https://api.bochaai.com/v1/web-search', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({ query, count: maxResults, summary: true })
  })
  if (!res.ok) throw new Error(`Bocha HTTP ${res.status}`)
  const data = (await res.json()) as {
    data?: { webPages?: { value?: Array<{ name: string; url: string; snippet: string }> } }
  }
  return (data.data?.webPages?.value ?? []).map((r) => ({
    title: r.name,
    url: r.url,
    snippet: r.snippet,
    engine: 'Bocha'
  }))
}

async function searchBrave(query: string, apiKey: string, maxResults: number): Promise<SearchResultItem[]> {
  const url = `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=${maxResults}`
  const res = await fetch(url, {
    headers: { 'X-Subscription-Token': apiKey, Accept: 'application/json' }
  })
  if (!res.ok) throw new Error(`Brave HTTP ${res.status}`)
  const data = (await res.json()) as {
    web?: { results?: Array<{ title: string; url: string; description: string }> }
  }
  return (data.web?.results ?? []).map((r) => ({
    title: r.title,
    url: r.url,
    snippet: r.description,
    engine: 'Brave'
  }))
}

async function searchExa(query: string, apiKey: string, maxResults: number): Promise<SearchResultItem[]> {
  const res = await fetch('https://api.exa.ai/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey },
    body: JSON.stringify({ query, numResults: maxResults, contents: { text: { maxCharacters: 400 } } })
  })
  if (!res.ok) throw new Error(`Exa HTTP ${res.status}`)
  const data = (await res.json()) as {
    results?: Array<{ title: string; url: string; text?: string }>
  }
  return (data.results ?? []).map((r) => ({
    title: r.title || r.url,
    url: r.url,
    snippet: r.text ?? '',
    engine: 'Exa'
  }))
}

async function searchSearxng(query: string, baseUrl: string, maxResults: number): Promise<SearchResultItem[]> {
  const endpoint = `${baseUrl.replace(/\/$/, '')}/search?q=${encodeURIComponent(query)}&format=json`
  const res = await fetch(endpoint)
  if (!res.ok) throw new Error(`SearXNG HTTP ${res.status}`)
  const data = (await res.json()) as {
    results?: Array<{ title: string; url: string; content?: string }>
  }
  return (data.results ?? []).slice(0, maxResults).map((r) => ({
    title: r.title,
    url: r.url,
    snippet: r.content ?? '',
    engine: 'SearXNG'
  }))
}

async function searchDuckDuckGo(query: string, maxResults: number): Promise<SearchResultItem[]> {
  const res = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
    }
  })
  if (!res.ok) throw new Error(`DuckDuckGo HTTP ${res.status}`)
  const html = await res.text()
  const items: SearchResultItem[] = []
  const linkRe = /<a[^>]+class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi
  let m: RegExpExecArray | null
  while ((m = linkRe.exec(html)) !== null && items.length < maxResults) {
    let href = m[1]
    const uddg = href.match(/[?&]uddg=([^&]+)/)
    if (uddg) href = decodeURIComponent(uddg[1])
    const title = m[2].replace(/<[^>]+>/g, '').trim()
    if (href.startsWith('http') && title) {
      items.push({ title, url: href, snippet: '', engine: 'DuckDuckGo' })
    }
  }
  return items
}

async function runSingleEngine(
  engine: SearchEngineConfig,
  query: string,
  maxResults: number,
  vault: SecretVault
): Promise<SearchResultItem[]> {
  const key = vault.getSecret(`search:${engine.id}`)
  if (engine.requiresApiKey && !key) {
    throw new Error(`引擎 ${engine.name} 缺少 API Key`)
  }
  switch (engine.id) {
    case 'tavily':
      return searchTavily(query, key!, maxResults)
    case 'bocha':
      return searchBocha(query, key!, maxResults)
    case 'brave':
      return searchBrave(query, key!, maxResults)
    case 'exa':
      return searchExa(query, key!, maxResults)
    case 'searxng':
      return searchSearxng(query, engine.baseUrl || 'http://localhost:8080', maxResults)
    case 'duckduckgo':
    default:
      return searchDuckDuckGo(query, maxResults)
  }
}

export function createWebSearchTool(store: AppStore, vault: SecretVault): RegisteredTool {
  return {
    definition: {
      name: 'web_search',
      riskLevel: 'network',
      description:
        '联网搜索最新资料（按优先级自动路由已启用的搜索引擎：Tavily / 博查 / Brave / Exa / SearXNG / DuckDuckGo 兜底）。',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: '搜索关键词' },
          max_results: { type: 'integer', description: '返回条数（默认 5）' }
        },
        required: ['query']
      }
    },
    execute: async (args) => {
      const query = String(args.query ?? '').trim()
      if (!query) return { output: '缺少 query 参数', isError: true }
      const maxResults = Math.min(10, Math.max(1, Number(args.max_results ?? 5)))
      const engines = [...store.getSettings().searchEngines]
        .filter((e) => e.enabled)
        .sort((a, b) => a.priority - b.priority)

      const errors: string[] = []
      for (const engine of engines) {
        if (engine.requiresApiKey && !vault.hasSecret(`search:${engine.id}`)) {
          continue
        }
        try {
          const results = await runSingleEngine(engine, query, maxResults, vault)
          if (results.length > 0) {
            const text = results
              .map(
                (r, idx) =>
                  `${idx + 1}. [${r.title}](${r.url}) (${r.engine})\n   ${r.snippet || '(无摘要，可用 web_fetch 读取正文)'}`
              )
              .join('\n\n')
            return {
              output: text,
              metadata: { engine: engine.id, results }
            }
          }
        } catch (err) {
          errors.push(`${engine.name}: ${err instanceof Error ? err.message : String(err)}`)
        }
      }

      return {
        output: `未能获取到搜索结果。${errors.length > 0 ? '尝试详情: ' + errors.join('; ') : '请在设置中配置至少一个搜索引擎。'}`,
        isError: true
      }
    }
  }
}
