import React, { useEffect, useMemo, useRef, useState } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { splitMarkdownBlocks } from '../../utils/markdown-blocks'

interface StreamingMarkdownProps {
  text: string
  components: Components
  streaming?: boolean
  preview?: boolean
}

interface HastNode {
  type: string
  tagName?: string
  value?: string
  properties?: Record<string, unknown>
  children?: HastNode[]
}

/**
 * Splits HAST text nodes (outside <pre>) along append-only chunk boundaries
 * so each newly revealed slice plays a GPU-composited ink-wipe fade-in once,
 * without ever restarting earlier slices or bloating completed blocks.
 */
function createRehypeInkReveal(cuts: number[]) {
  return () => (tree: HastNode): void => {
    if (cuts.length < 2) return
    let offset = 0

    const walk = (node: HastNode): void => {
      if (!node.children || node.tagName === 'pre') return
      const nextChildren: HastNode[] = []
      for (const child of node.children) {
        if (child.type === 'text' && typeof child.value === 'string' && child.value.length > 0) {
          const text = child.value
          const nodeStart = offset
          const nodeEnd = offset + text.length
          offset = nodeEnd

          let cursor = nodeStart
          for (let i = 0; i < cuts.length - 1; i++) {
            const segStart = cuts[i]
            const segEnd = cuts[i + 1]
            if (segEnd <= cursor) continue
            if (segStart >= nodeEnd) break
            const sliceStart = Math.max(cursor, segStart)
            const sliceEnd = Math.min(nodeEnd, segEnd)
            if (sliceEnd > sliceStart) {
              nextChildren.push({
                type: 'element',
                tagName: 'span',
                properties: { className: ['ea-ink-reveal'] },
                children: [{ type: 'text', value: text.slice(sliceStart - nodeStart, sliceEnd - nodeStart) }]
              })
              cursor = sliceEnd
            }
          }
          if (cursor < nodeEnd) {
            nextChildren.push({
              type: 'element',
              tagName: 'span',
              properties: { className: ['ea-ink-reveal'] },
              children: [{ type: 'text', value: text.slice(cursor - nodeStart) }]
            })
          }
        } else {
          walk(child)
          nextChildren.push(child)
        }
      }
      node.children = nextChildren
    }

    walk(tree)
  }
}

function normalizeMarkdownLinkSpaces(md: string): string {
  // CommonMark rejects unescaped spaces in link destinations (e.g. Windows paths like "Ethan's Agent").
  // Encode spaces inside `[label](file://...)` or `[label](http(s)://...)` so react-markdown parses them as links.
  return md.replace(
    /\[([^\]]+)\]\(((?:file|https?):\/\/[^)\r\n]+)\)/g,
    (_match, label: string, url: string) => {
      if (!url.includes(' ')) return `[${label}](${url})`
      return `[${label}](${url.replace(/ /g, '%20')})`
    }
  )
}

/**
 * Allows http(s), mailto, file://, and relative/anchor paths while blocking script URLs.
 * react-markdown's defaultUrlTransform strips `file://` to empty string, which breaks clickable local file links.
 */
export function safeMarkdownUrlTransform(url: string): string {
  const trimmed = url.trim()
  if (!trimmed) return ''
  const colonIdx = trimmed.indexOf(':')
  const slashIdx = trimmed.indexOf('/')
  const queryIdx = trimmed.indexOf('?')
  const hashIdx = trimmed.indexOf('#')
  const hasScheme =
    colonIdx > 0 &&
    (slashIdx === -1 || colonIdx < slashIdx) &&
    (queryIdx === -1 || colonIdx < queryIdx) &&
    (hashIdx === -1 || colonIdx < hashIdx)

  if (!hasScheme) {
    return trimmed
  }
  const scheme = trimmed.slice(0, colonIdx).toLowerCase()
  if (scheme === 'http' || scheme === 'https' || scheme === 'mailto' || scheme === 'file') {
    return trimmed
  }
  // Windows drive-letter absolute path like C:\foo\bar.ts
  if (scheme.length === 1 && /^[a-z]$/.test(scheme)) {
    return trimmed
  }
  return ''
}

const MemoizedMarkdownBlock: React.FC<{ block: string; components: Components }> = React.memo(
  ({ block, components }) => (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      urlTransform={safeMarkdownUrlTransform}
      components={components}
    >
      {block}
    </ReactMarkdown>
  )
)
MemoizedMarkdownBlock.displayName = 'MemoizedMarkdownBlock'

/**
 * Renders the single actively streaming trailing block with a smooth ~36ms
 * ink-wipe reveal so newly arriving text feathers smoothly into focus.
 */
const ActiveStreamingBlock: React.FC<{ block: string; components: Components }> = React.memo(
  ({ block, components }) => {
    const canAnimate = typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function'
    const [state, setState] = useState<{ shownLen: number; cuts: number[] }>(() =>
      canAnimate
        ? { shownLen: Math.min(block.length, 4), cuts: block.length > 0 ? [0, Math.min(block.length, 4)] : [0] }
        : { shownLen: block.length, cuts: [0] }
    )
    const targetRef = useRef(block)
    const shownRef = useRef(state.shownLen)
    const lastCommitRef = useRef(0)
    const rafRef = useRef<number | null>(null)

    targetRef.current = block

    useEffect(() => {
      if (!canAnimate) return

      if (block.length < shownRef.current) {
        shownRef.current = block.length
        setState({ shownLen: block.length, cuts: block.length > 0 ? [0, block.length] : [0] })
        return
      }

      if (shownRef.current >= block.length) return
      if (rafRef.current !== null) return

      const tick = (now: number): void => {
        const targetLen = targetRef.current.length
        const backlog = targetLen - shownRef.current
        if (backlog <= 0) {
          rafRef.current = null
          return
        }
        // Commit a new ink-wipe slice every ~36ms for velvety feathered reveal without excess spans
        if (now - lastCommitRef.current >= 36) {
          lastCommitRef.current = now
          const step = Math.max(3, Math.ceil(backlog * 0.34))
          const nextLen = Math.min(targetLen, shownRef.current + step)
          shownRef.current = nextLen
          setState((prev) => ({
            shownLen: nextLen,
            cuts: prev.cuts[prev.cuts.length - 1] === nextLen ? prev.cuts : [...prev.cuts, nextLen]
          }))
          if (nextLen >= targetLen) {
            rafRef.current = null
            return
          }
        }
        rafRef.current = window.requestAnimationFrame(tick)
      }

      rafRef.current = window.requestAnimationFrame(tick)
    }, [block, canAnimate])

    useEffect(() => {
      return () => {
        if (rafRef.current !== null && typeof window !== 'undefined') {
          window.cancelAnimationFrame(rafRef.current)
          rafRef.current = null
        }
      }
    }, [])

    const visibleBlock = canAnimate && state.shownLen < block.length ? block.slice(0, state.shownLen) : block
    const rehypePlugins = useMemo(
      () => (canAnimate && state.cuts.length >= 2 ? [createRehypeInkReveal(state.cuts)] : []),
      [canAnimate, state.cuts]
    )

    return (
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={rehypePlugins}
        urlTransform={safeMarkdownUrlTransform}
        components={components}
      >
        {visibleBlock}
      </ReactMarkdown>
    )
  }
)
ActiveStreamingBlock.displayName = 'ActiveStreamingBlock'

export const StreamingMarkdown: React.FC<StreamingMarkdownProps> = React.memo(
  ({ text, components, streaming, preview }) => {
    const normalized = useMemo(
      () => (text && !preview ? normalizeMarkdownLinkSpaces(text) : ''),
      [text, preview]
    )
    const streamingBlocks = useMemo(
      () => (streaming && !preview && normalized ? splitMarkdownBlocks(normalized) : null),
      [streaming, preview, normalized]
    )

    if (!text) return null
    return (
      <div className={preview ? 'assistant-stream-preview' : 'ea-markdown assistant-markdown'}>
        {preview ? (
          <>
            {text}
            {streaming && <span className="lg-caret-blink" aria-hidden="true" />}
          </>
        ) : streamingBlocks ? (
          streamingBlocks.map((block, idx) =>
            idx === streamingBlocks.length - 1 ? (
              <ActiveStreamingBlock key={idx} block={block} components={components} />
            ) : (
              <MemoizedMarkdownBlock key={idx} block={block} components={components} />
            )
          )
        ) : (
          <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            urlTransform={safeMarkdownUrlTransform}
            components={components}
          >
            {normalized}
          </ReactMarkdown>
        )}
      </div>
    )
  }
)
StreamingMarkdown.displayName = 'StreamingMarkdown'
