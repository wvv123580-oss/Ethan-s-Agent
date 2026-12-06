import React from 'react'

// Light-mode calibrated ANSI SGR color parser (WCAG AA contrast on white/ice-white surfaces)
const ANSI_COLORS: Record<number, string> = {
  30: '#0F172A',
  31: '#B91C1C',
  32: '#15803D',
  33: '#B45309',
  34: '#0369A1',
  35: '#7E22CE',
  36: '#0E7490',
  37: '#475569',
  90: '#64748B',
  91: '#DC2626',
  92: '#16A34A',
  93: '#D97706',
  94: '#0284C7',
  95: '#9333EA',
  96: '#0891B2',
  97: '#334155'
}

export const AnsiText: React.FC<{ text: string }> = ({ text }) => {
  // eslint-disable-next-line no-control-regex
  const parts = text.split(/(\u001b\[[0-9;]*m)/g)
  let currentColor: string | undefined
  let bold = false

  return (
    <>
      {parts.map((part, idx) => {
        // eslint-disable-next-line no-control-regex
        const match = part.match(/^\u001b\[([0-9;]*)m$/)
        if (match) {
          const codes = match[1]
            .split(';')
            .filter(Boolean)
            .map((n) => Number(n))
          if (codes.length === 0 || codes.includes(0)) {
            currentColor = undefined
            bold = false
          } else {
            for (const c of codes) {
              if (c === 1) bold = true
              else if (c === 22) bold = false
              else if (c === 39) currentColor = undefined
              else if (ANSI_COLORS[c]) currentColor = ANSI_COLORS[c]
            }
          }
          return null
        }
        if (!part) return null
        return (
          <span
            key={idx}
            style={{
              color: currentColor,
              fontWeight: bold ? 600 : undefined
            }}
          >
            {part}
          </span>
        )
      })}
    </>
  )
}
