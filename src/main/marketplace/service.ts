import {
  MCP_MARKETPLACE_CATALOG,
  SKILL_MARKETPLACE_CATALOG,
  type MarketplaceFetchResult,
  type McpConfigField,
  type McpMarketCategory,
  type McpMarketItem,
  type SkillMarketCategory,
  type SkillMarketItem
} from '../../shared/marketplace-catalog'
import type { McpTransportType } from '../../shared/types/mcp'

const CACHE_TTL_MS = 5 * 60 * 1000
const USER_AGENT = "Ethans-Agent/1.5 (Desktop AI Agent)"

interface CacheEntry<T> {
  key: string
  data: MarketplaceFetchResult<T>
  expiresAt: number
}

function classifyMcpCategory(text: string): McpMarketCategory {
  const lower = text.toLowerCase()
  if (/(file|filesystem|fs|disk|folder|local|desktop|os|shell|terminal)/i.test(lower)) {
    return '本地与文件'
  }
  if (/(memory|knowledge|graph|rag|vector|thinking|reason|note|obsidian|notion|wiki)/i.test(lower)) {
    return '知识与记忆'
  }
  if (/(browser|playwright|puppeteer|web|fetch|search|scrape|crawl|http|url|firecrawl|tavily|brave)/i.test(lower)) {
    return '联网与浏览器'
  }
  if (/(git|github|gitlab|code|repo|docker|k8s|kubernetes|sentry|linear|jira|vercel|npm|dev|api|sdk|docs|context7)/i.test(lower)) {
    return '代码与研发'
  }
  return '数据与效率'
}

function classifySkillCategory(text: string): SkillMarketCategory {
  const lower = text.toLowerCase()
  if (/(code|dev|git|mcp|frontend|backend|debug|test|webapp|software|engineer|api|react|typescript|python|sql|docker|artifact|skill-creator)/i.test(lower)) {
    return '开发工程'
  }
  if (/(research|analy|data|excel|xlsx|csv|chart|finance|market|competitor|pdf|report)/i.test(lower)) {
    return '调研分析'
  }
  if (/(write|writing|doc|docx|copy|brand|blog|content|comm|email|translate|polish|humaniz|coauthor)/i.test(lower)) {
    return '写作润色'
  }
  if (/(ppt|pptx|slide|meeting|office|slack|schedule|calendar|workflow|product|prd)/i.test(lower)) {
    return '办公效率'
  }
  return '学习与生活'
}

function parseSkillFrontmatter(raw: string, fallbackName: string): {
  name: string
  description: string
  body: string
} {
  const match = raw.match(/^---\s*\r?\n([\s\S]*?)\r?\n---\s*(?:\r?\n)?([\s\S]*)$/)
  if (!match) {
    return { name: fallbackName, description: '', body: raw.trim() }
  }
  const fm = match[1]
  const body = (match[2] ?? '').trim()
  const nameMatch = fm.match(/^name:\s*(.+)$/m)
  const descMatch = fm.match(/^description:\s*(.+)$/m)
  const stripQuotes = (v: string): string => v.trim().replace(/^["']|["']$/g, '').trim()
  return {
    name: nameMatch ? stripQuotes(nameMatch[1]) : fallbackName,
    description: descMatch ? stripQuotes(descMatch[1]) : '',
    body: body || raw.trim()
  }
}

export function parseOfficialMcpRegistryPayload(payload: unknown): McpMarketItem[] {
  const servers = (payload as { servers?: unknown[] })?.servers
  if (!Array.isArray(servers)) return []

  const items: McpMarketItem[] = []
  const seen = new Set<string>()

  for (const entry of servers) {
    if (!entry || typeof entry !== 'object') continue
    const rec = entry as {
      server?: Record<string, unknown>
      _meta?: Record<string, Record<string, unknown>>
    }
    const metaOfficial = rec._meta?.['io.modelcontextprotocol.registry/official']
    if (metaOfficial && metaOfficial.isLatest === false) continue

    const srv = rec.server
    if (!srv || typeof srv !== 'object') continue
    const rawName = typeof srv.name === 'string' ? srv.name.trim() : ''
    if (!rawName || seen.has(rawName.toLowerCase())) continue

    const title =
      typeof srv.title === 'string' && srv.title.trim()
        ? srv.title.trim()
        : rawName.split('/').pop() || rawName
    const description =
      typeof srv.description === 'string' && srv.description.trim()
        ? srv.description.trim()
        : '来自官方 MCP Registry 的远程或本地扩展服务'
    const version = typeof srv.version === 'string' ? srv.version : undefined
    const websiteUrl =
      typeof srv.websiteUrl === 'string'
        ? srv.websiteUrl
        : typeof (srv.repository as { url?: unknown } | undefined)?.url === 'string'
          ? String((srv.repository as { url: string }).url)
          : undefined

    let transport: McpTransportType | null = null
    let command: string | undefined
    let args: string[] | undefined
    let url: string | undefined
    const configFields: McpConfigField[] = []

    const packages = Array.isArray(srv.packages) ? (srv.packages as Array<Record<string, unknown>>) : []
    const remotes = Array.isArray(srv.remotes) ? (srv.remotes as Array<Record<string, unknown>>) : []

    const npmPkg = packages.find((p) => p.registryType === 'npm' && typeof p.identifier === 'string')
    const pypiPkg = packages.find((p) => p.registryType === 'pypi' && typeof p.identifier === 'string')

    // Skip configurations we cannot faithfully represent instead of silently dropping arguments.
    const selectedPackage = npmPkg ?? pypiPkg
    if (selectedPackage && ['runtimeArguments', 'packageArguments'].some((key) =>
      Array.isArray(selectedPackage[key]) && (selectedPackage[key] as unknown[]).length > 0)) continue
    if (npmPkg) {
      transport = 'stdio'
      command = 'npx'
      args = ['-y', `${npmPkg.identifier}${npmPkg.version ? '@' + npmPkg.version : ''}`]
      const envVars = Array.isArray(npmPkg.environmentVariables)
        ? (npmPkg.environmentVariables as Array<Record<string, unknown>>)
        : []
      for (const ev of envVars) {
        if (typeof ev.name === 'string' && ev.name.trim()) {
          configFields.push({
            key: ev.name.trim(),
            label: typeof ev.description === 'string' && ev.description.trim() ? ev.description.trim() : ev.name.trim(),
            placeholder: `输入 ${ev.name.trim()}`,
            target: 'env',
            required: Boolean(ev.isRequired),
            secret: Boolean(ev.isSecret)
          })
        }
      }
    } else if (pypiPkg) {
      transport = 'stdio'
      command = 'uvx'
      args = [`${pypiPkg.identifier}${pypiPkg.version ? '==' + pypiPkg.version : ''}`]
      const envVars = Array.isArray(pypiPkg.environmentVariables)
        ? (pypiPkg.environmentVariables as Array<Record<string, unknown>>)
        : []
      for (const ev of envVars) {
        if (typeof ev.name === 'string' && ev.name.trim()) {
          configFields.push({
            key: ev.name.trim(),
            label: typeof ev.description === 'string' && ev.description.trim() ? ev.description.trim() : ev.name.trim(),
            placeholder: `输入 ${ev.name.trim()}`,
            target: 'env',
            required: Boolean(ev.isRequired),
            secret: Boolean(ev.isSecret)
          })
        }
      }
    } else if (remotes.length > 0) {
      const rem = remotes.find((r) => typeof r.url === 'string' && /^https?:\/\//i.test(String(r.url)))
      if (rem && !(Array.isArray(rem.headers) && rem.headers.length > 0)) {
        transport = rem.type === 'sse' ? 'sse' : 'streamable-http'
        url = String(rem.url)
      }
    }

    if (!transport) continue
    seen.add(rawName.toLowerCase())

    const author = rawName.includes('/') ? rawName.split('/')[0] : 'MCP Registry'
    items.push({
      id: `live-mcp-reg-${rawName.replace(/[^a-z0-9_-]/gi, '_')}`,
      name: rawName.split('/').pop() || rawName,
      title,
      description,
      category: classifyMcpCategory(`${rawName} ${title} ${description}`),
      tags: [
        transport === 'stdio' ? (command === 'uvx' ? 'PyPI' : 'npm') : 'Remote',
        ...(configFields.length === 0 ? ['免Key'] : ['需配置']),
        '官方注册表'
      ],
      author,
      transport,
      command,
      args,
      url,
      configFields: configFields.length > 0 ? configFields : undefined,
      source: 'MCP 官方注册表',
      sourceUrl: websiteUrl,
      version
    })
  }

  return items
}

export function parseNpmMcpSearchPayload(payload: unknown): McpMarketItem[] {
  const objects = (payload as { objects?: unknown[] })?.objects
  if (!Array.isArray(objects)) return []

  const items: McpMarketItem[] = []
  for (const entry of objects) {
    if (!entry || typeof entry !== 'object') continue
    const obj = entry as {
      downloads?: { monthly?: number }
      package?: {
        name?: string
        version?: string
        description?: string
        keywords?: string[]
        publisher?: { username?: string }
        links?: { homepage?: string; repository?: string; npm?: string }
      }
    }
    const pkg = obj.package
    const pkgName = pkg?.name?.trim()
    if (!pkgName) continue
    const description = pkg?.description?.trim() || `npm 社区 MCP 服务包：${pkgName}`
    const shortName = pkgName.replace(/^@[^/]+\//, '')
    const rawKeywords = Array.isArray(pkg?.keywords) ? pkg!.keywords.slice(0, 3) : []

    items.push({
      id: `live-mcp-npm-${pkgName.replace(/[^a-z0-9_-]/gi, '_')}`,
      name: shortName,
      title: pkgName,
      description,
      category: classifyMcpCategory(`${pkgName} ${description} ${rawKeywords.join(' ')}`),
      tags: ['npm 实时', ...rawKeywords.filter((k) => k && k.length <= 16).slice(0, 2)],
      author: pkg?.publisher?.username ? `npm · ${pkg.publisher.username}` : 'npm 社区',
      transport: 'stdio',
      command: 'npx',
      args: ['-y', `${pkgName}${pkg?.version ? '@' + pkg.version : ''}`],
      source: 'npm 实时',
      sourceUrl: pkg?.links?.homepage || pkg?.links?.repository || pkg?.links?.npm,
      version: pkg?.version,
      downloads: obj.downloads?.monthly
    })
  }
  return items
}

export function parseAwesomeSkillsMarkdown(markdown: string): SkillMarketItem[] {
  const items: SkillMarketItem[] = []
  const seen = new Set<string>()
  const lineRegex = /^\s*[-*]\s+\*\*\[([^\]]+)\]\((https:\/\/github\.com\/([^/]+)\/([^/)]+)(?:\/(?:tree|blob)\/([^/]+)\/([^)]+))?)\)\*\*\s*[-–—:]\s*(.+)$/gm

  let m: RegExpExecArray | null
  while ((m = lineRegex.exec(markdown)) !== null) {
    const [, rawName, repoUrl, owner, repo, branch, subPath, rawDesc] = m
    const name = rawName.trim()
    const slug = name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
    if (!name || !slug || seen.has(slug)) continue
    seen.add(slug)

    const cleanDesc = rawDesc.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').trim()
    const cleanSub = subPath ? subPath.replace(/\/+$/, '') : ''
    const ref = branch || 'main'
    const rawContentUrl = cleanSub
      ? cleanSub.toLowerCase().endsWith('.md')
        ? `https://raw.githubusercontent.com/${owner}/${repo}/${ref}/${cleanSub}`
        : `https://raw.githubusercontent.com/${owner}/${repo}/${ref}/${cleanSub}/SKILL.md`
      : `https://raw.githubusercontent.com/${owner}/${repo}/${ref}/SKILL.md`

    items.push({
      id: `live-skill-awesome-${slug}`,
      slug,
      name,
      description: cleanDesc || `来自 GitHub (${owner}/${repo}) 的开源 Agent 技能`,
      category: classifySkillCategory(`${name} ${cleanDesc}`),
      tags: ['社区开源', owner],
      author: `GitHub · ${owner}`,
      content: '',
      source: 'Awesome Skills',
      sourceUrl: repoUrl,
      rawContentUrl
    })
    if (items.length >= 40) break
  }

  return items
}

export class MarketplaceService {
  private mcpCache = new Map<string, CacheEntry<McpMarketItem>>()
  private skillCache: CacheEntry<SkillMarketItem> | null = null
  private skillContentCache = new Map<string, string>()

  async fetchMcpCatalog(options?: {
    query?: string
    forceRefresh?: boolean
  }): Promise<MarketplaceFetchResult<McpMarketItem>> {
    const q = (options?.query ?? '').trim()
    const cacheKey = q.toLowerCase()
    const cached = this.mcpCache.get(cacheKey)
    if (!options?.forceRefresh && cached && cached.expiresAt > Date.now()) {
      return cached.data
    }

    const officialUrl = q
      ? `https://registry.modelcontextprotocol.io/v0/servers?limit=30&search=${encodeURIComponent(q)}`
      : 'https://registry.modelcontextprotocol.io/v0/servers?limit=36'
    const npmQuery = q ? `mcp-server ${q}` : 'modelcontextprotocol server'
    const npmUrl = `https://registry.npmjs.org/-/v1/search?text=${encodeURIComponent(npmQuery)}&size=20`

    const [officialRes, npmRes] = await Promise.allSettled([
      fetch(officialUrl, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
        signal: AbortSignal.timeout(9000)
      }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`)))),
      fetch(npmUrl, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
        signal: AbortSignal.timeout(9000)
      }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
    ])

    const officialItems =
      officialRes.status === 'fulfilled' ? parseOfficialMcpRegistryPayload(officialRes.value) : []
    const npmItems = npmRes.status === 'fulfilled' ? parseNpmMcpSearchPayload(npmRes.value) : []

    const combined: McpMarketItem[] = []
    const seenKeys = new Set<string>()
    for (const item of [...officialItems, ...npmItems]) {
      const k = `${item.title.toLowerCase()}|${item.args?.join(' ') ?? item.url ?? ''}`
      if (seenKeys.has(k)) continue
      seenKeys.add(k)
      combined.push(item)
    }

    const sources: string[] = []
    if (officialItems.length > 0) sources.push('MCP 官方注册表')
    if (npmItems.length > 0) sources.push('npm 实时')

    if (combined.length > 0) {
      const result: MarketplaceFetchResult<McpMarketItem> = {
        items: combined,
        sourceLabel: sources.join(' + '),
        online: true,
        fetchedAt: Date.now()
      }
      if (this.mcpCache.size >= 32) this.mcpCache.delete(this.mcpCache.keys().next().value!)
      this.mcpCache.set(cacheKey, { key: cacheKey, data: result, expiresAt: Date.now() + CACHE_TTL_MS })
      return result
    }

    const fallback: MarketplaceFetchResult<McpMarketItem> = {
      items: MCP_MARKETPLACE_CATALOG,
      sourceLabel: '内置精选（离线兜底）',
      online: false,
      fetchedAt: Date.now(),
      error: '在线 MCP 注册表暂不可达，已自动回退到内置精选目录'
    }
    return fallback
  }

  async fetchSkillCatalog(options?: {
    query?: string
    forceRefresh?: boolean
  }): Promise<MarketplaceFetchResult<SkillMarketItem>> {
    const q = (options?.query ?? '').trim().toLowerCase()

    let baseResult: MarketplaceFetchResult<SkillMarketItem> | null =
      !options?.forceRefresh && this.skillCache && this.skillCache.expiresAt > Date.now()
        ? this.skillCache.data
        : null

    if (!baseResult) {
      const [anthropicRes, awesomeRes] = await Promise.allSettled([
        this.fetchAnthropicOfficialSkills(),
        fetch(
          'https://raw.githubusercontent.com/ComposioHQ/awesome-claude-skills/master/README.md',
          {
            headers: { 'User-Agent': USER_AGENT },
            signal: AbortSignal.timeout(9000)
          }
        ).then((r) => (r.ok ? r.text() : Promise.reject(new Error(`HTTP ${r.status}`))))
      ])

      const anthropicItems = anthropicRes.status === 'fulfilled' ? anthropicRes.value : []
      const awesomeItems =
        awesomeRes.status === 'fulfilled' ? parseAwesomeSkillsMarkdown(awesomeRes.value) : []

      const combined: SkillMarketItem[] = []
      const seenSlugs = new Set<string>()
      for (const item of [...anthropicItems, ...awesomeItems]) {
        if (seenSlugs.has(item.slug.toLowerCase())) continue
        seenSlugs.add(item.slug.toLowerCase())
        combined.push(item)
      }

      const sources: string[] = []
      if (anthropicItems.length > 0) sources.push('Anthropic 官方 Skills')
      if (awesomeItems.length > 0) sources.push('Awesome Skills 社区')

      if (combined.length > 0) {
        baseResult = {
          items: combined,
          sourceLabel: sources.join(' + '),
          online: true,
          fetchedAt: Date.now()
        }
        this.skillCache = {
          key: 'all',
          data: baseResult,
          expiresAt: Date.now() + CACHE_TTL_MS
        }
      } else {
        baseResult = {
          items: SKILL_MARKETPLACE_CATALOG,
          sourceLabel: '内置精选（离线兜底）',
          online: false,
          fetchedAt: Date.now(),
          error: '在线技能仓库暂不可达，已自动回退到内置精选目录'
        }
      }
    }

    if (!q) return baseResult
    return {
      ...baseResult,
      items: baseResult.items.filter(
        (item) =>
          item.name.toLowerCase().includes(q) ||
          item.slug.toLowerCase().includes(q) ||
          item.description.toLowerCase().includes(q) ||
          item.category.toLowerCase().includes(q) ||
          item.tags.some((t) => t.toLowerCase().includes(q))
      )
    }
  }

  private async fetchAnthropicOfficialSkills(): Promise<SkillMarketItem[]> {
    const manifestUrl =
      'https://raw.githubusercontent.com/anthropics/skills/main/.claude-plugin/marketplace.json'
    const res = await fetch(manifestUrl, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(9000)
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const manifest = (await res.json()) as {
      plugins?: Array<{ name?: string; description?: string; skills?: string[] }>
    }

    const skillPaths: string[] = []
    for (const plugin of manifest.plugins ?? []) {
      for (const sp of plugin.skills ?? []) {
        const clean = sp.replace(/^\.?\//, '').replace(/\/+$/, '')
        if (clean && !skillPaths.includes(clean)) skillPaths.push(clean)
      }
    }

    const settled = await Promise.allSettled(
      skillPaths.slice(0, 24).map(async (relDir): Promise<SkillMarketItem | null> => {
        const slug = relDir.split('/').pop() || relDir
        const rawUrl = `https://raw.githubusercontent.com/anthropics/skills/main/${relDir}/SKILL.md`
        const r = await fetch(rawUrl, {
          headers: { 'User-Agent': USER_AGENT },
          signal: AbortSignal.timeout(8000)
        })
        if (!r.ok) return null
        const rawMd = await r.text()
        const parsed = parseSkillFrontmatter(rawMd, slug)
        this.skillContentCache.set(rawUrl, parsed.body)
        return {
          id: `live-skill-anthropic-${slug}`,
          slug,
          name: parsed.name || slug,
          description: parsed.description || `Anthropic 官方开源技能：${slug}`,
          category: classifySkillCategory(`${parsed.name} ${slug} ${parsed.description}`),
          tags: ['Anthropic 官方', 'SKILL.md'],
          author: 'Anthropic 官方',
          featured: true,
          content: parsed.body,
          source: 'Anthropic 官方',
          sourceUrl: `https://github.com/anthropics/skills/tree/main/${relDir}`,
          rawContentUrl: rawUrl
        }
      })
    )

    return settled
      .filter((r): r is PromiseFulfilledResult<SkillMarketItem | null> => r.status === 'fulfilled')
      .map((r) => r.value)
      .filter((v): v is SkillMarketItem => Boolean(v))
  }

  async fetchSkillContent(rawUrl: string): Promise<{ ok: boolean; content?: string; error?: string }> {
    const cleanUrl = rawUrl.trim()
    if (!/^https:\/\/raw\.githubusercontent\.com\//i.test(cleanUrl)) {
      return { ok: false, error: '仅支持从 GitHub Raw 仓库读取技能内容' }
    }
    if (!/\/SKILL\.md$/i.test(new URL(cleanUrl).pathname)) {
      return { ok: false, error: '请选择 SKILL.md，仓库说明不能作为技能安装' }
    }
    const cached = this.skillContentCache.get(cleanUrl)
    if (cached) return validateStandaloneSkill(cached)

    try {
      const res = await fetch(cleanUrl, {
        headers: { 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(9000)
      })
      if (!res.ok) {
        return { ok: false, error: `拉取技能内容失败 (HTTP ${res.status})` }
      }
      const rawText = await res.text()
      const parsed = parseSkillFrontmatter(rawText, 'skill')
      if (this.skillContentCache.size >= 64) this.skillContentCache.clear()
      this.skillContentCache.set(cleanUrl, parsed.body)
      return validateStandaloneSkill(parsed.body)
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  }
}

export function validateStandaloneSkill(content: string): { ok: boolean; content?: string; error?: string } {
  if (!content.trim() || content.length > 256 * 1024) {
    return { ok: false, error: '技能正文为空或超过 256KB' }
  }
  if (/(?:scripts|references|assets)\/[\w./-]+/i.test(content)) {
    return { ok: false, error: '此技能依赖配套文件，请从来源仓库将完整技能目录放入技能目录后使用' }
  }
  return { ok: true, content }
}
