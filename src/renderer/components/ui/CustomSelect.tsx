import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { CaretDown, Check } from '@phosphor-icons/react'

export interface CustomSelectOption {
  value: string
  label: string
  description?: string
  disabled?: boolean
}

interface CustomSelectProps {
  value: string
  onChange: (value: string) => void
  options: CustomSelectOption[]
  placeholder?: string
  disabled?: boolean
  className?: string
  size?: 'sm' | 'md'
  ariaLabel?: string
}

interface MenuPosition {
  top: number
  left: number
  width: number
  openUpward: boolean
}

export const CustomSelect: React.FC<CustomSelectProps> = ({
  value,
  onChange,
  options,
  placeholder = '请选择',
  disabled = false,
  className = '',
  size = 'md',
  ariaLabel
}) => {
  const [open, setOpen] = useState(false)
  const [mounted, setMounted] = useState(false)
  const [pos, setPos] = useState<MenuPosition | null>(null)
  const [activeIdx, setActiveIdx] = useState<number>(-1)

  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  const selectedOption = options.find((o) => o.value === value)

  useEffect(() => { if (disabled) setOpen(false) }, [disabled])

  useEffect(() => {
    if (open) {
      setMounted(true)
      return undefined
    }
    if (mounted) {
      const timer = setTimeout(() => setMounted(false), 150)
      return () => clearTimeout(timer)
    }
    return undefined
  }, [open, mounted])

  useEffect(() => {
    if (!open) return
    const idx = options.findIndex((o) => o.value === value)
    setActiveIdx(idx >= 0 ? idx : 0)
    // Only reset keyboard highlight when opening or value changes, not on inline options identity churn
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, value])

  const updatePosition = (): void => {
    const el = triggerRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const estimatedMenuHeight = Math.min(260, options.length * 34 + 12)
    const spaceBelow = window.innerHeight - rect.bottom
    const openUpward = spaceBelow < estimatedMenuHeight && rect.top > estimatedMenuHeight
    const width = Math.max(rect.width, 148)
    const left = Math.min(rect.left, Math.max(8, window.innerWidth - width - 8))
    const top = openUpward ? rect.top - 6 : rect.bottom + 6
    setPos({ top, left, width, openUpward })
  }

  useLayoutEffect(() => {
    if (!open) return
    updatePosition()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, options.length])

  useEffect(() => {
    if (!open) return
    const onMouseDown = (e: MouseEvent): void => {
      const target = e.target as Node
      if (
        triggerRef.current &&
        !triggerRef.current.contains(target) &&
        menuRef.current &&
        !menuRef.current.contains(target)
      ) {
        setOpen(false)
      }
    }
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault()
        setOpen(false)
        triggerRef.current?.focus()
      } else if (e.key === 'Tab') {
        setOpen(false)
      } else if (e.key === 'ArrowDown') {
        e.preventDefault()
        setActiveIdx((prev) => {
          for (let step = 1; step <= options.length; step++) {
            const next = (prev + step + options.length) % options.length
            if (!options[next].disabled) return next
          }
          return -1
        })
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        setActiveIdx((prev) => {
          for (let step = 1; step <= options.length; step++) {
            const next = (prev - step + options.length * 2) % options.length
            if (!options[next].disabled) return next
          }
          return -1
        })
      } else if (e.key === 'Enter' && activeIdx >= 0 && options[activeIdx]) {
        e.preventDefault()
        const opt = options[activeIdx]
        if (!opt.disabled) {
          onChange(opt.value)
          setOpen(false)
          triggerRef.current?.focus()
        }
      }
    }
    const onScrollOrResize = (): void => {
      updatePosition()
    }
    document.addEventListener('mousedown', onMouseDown)
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('resize', onScrollOrResize)
    window.addEventListener('scroll', onScrollOrResize, true)
    return () => {
      document.removeEventListener('mousedown', onMouseDown)
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('resize', onScrollOrResize)
      window.removeEventListener('scroll', onScrollOrResize, true)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, activeIdx, options, onChange])

  const heightClass = size === 'sm' ? 'h-7 px-2.5 text-xs' : 'h-8 px-3 text-xs'

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => {
          if (!disabled) setOpen((v) => !v)
        }}
        className={`ea-focus lg-interactive ${heightClass} rounded-lg border bg-white hover:bg-zinc-50 inline-flex items-center justify-between gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${className}`}
        style={{
          background: 'var(--lg-content-surface)',
          borderColor: open ? 'var(--lg-border-blue)' : 'var(--lg-border-hairline)',
          color: selectedOption ? 'var(--lg-text-primary)' : 'var(--lg-text-muted)'
        }}
      >
        <span className="truncate text-left">
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <CaretDown
          size={11}
          className={`shrink-0 transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
          style={{ color: 'var(--lg-text-muted)' }}
          aria-hidden="true"
        />
      </button>

      {mounted &&
        pos &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            className={`lg-popover ${open ? 'lg-popover-enter' : 'lg-popover-exit'} fixed z-[100] max-h-64 overflow-y-auto ea-scroll rounded-xl p-1 space-y-0.5 text-xs`}
            style={{
              left: pos.left,
              top: pos.openUpward ? undefined : pos.top,
              bottom: pos.openUpward ? window.innerHeight - pos.top : undefined,
              width: pos.width
            }}
          >
            {options.map((opt, idx) => {
              const selected = opt.value === value
              const highlighted = idx === activeIdx
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={selected}
                  disabled={opt.disabled}
                  onMouseEnter={() => setActiveIdx(idx)}
                  onClick={() => {
                    if (opt.disabled) return
                    onChange(opt.value)
                    setOpen(false)
                    triggerRef.current?.focus()
                  }}
                  className="ea-focus lg-interactive w-full text-left px-2.5 py-1.5 rounded-lg flex items-center justify-between gap-2 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                  style={{
                    background: selected
                      ? 'var(--lg-blue-soft)'
                      : highlighted
                        ? 'var(--lg-content-subtle)'
                        : 'transparent',
                    color: selected ? 'var(--lg-blue)' : 'var(--lg-text-primary)'
                  }}
                >
                  <div className="min-w-0 flex-1">
                    <div className={`truncate ${selected ? 'font-semibold' : 'font-normal'}`}>
                      {opt.label}
                    </div>
                    {opt.description && (
                      <div
                        className="truncate text-[11px] mt-0.5"
                        style={{ color: 'var(--lg-text-muted)' }}
                      >
                        {opt.description}
                      </div>
                    )}
                  </div>
                  {selected && (
                    <Check
                      size={12}
                      weight="bold"
                      className="shrink-0"
                      style={{ color: 'var(--lg-blue)' }}
                      aria-hidden="true"
                    />
                  )}
                </button>
              )
            })}
          </div>,
          document.body
        )}
    </>
  )
}
