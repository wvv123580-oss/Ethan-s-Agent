import React from 'react'
import { Check } from '@phosphor-icons/react'

interface CustomCheckboxProps {
  checked: boolean
  onChange: (checked: boolean) => void
  label?: React.ReactNode
  disabled?: boolean
  className?: string
}

export const CustomCheckbox: React.FC<CustomCheckboxProps> = ({
  checked,
  onChange,
  label,
  disabled = false,
  className = ''
}) => {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => {
        if (!disabled) onChange(!checked)
      }}
      className={`ea-focus inline-flex items-center gap-2 text-left cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed select-none ${className}`}
    >
      <span
        className="w-4 h-4 rounded-[5px] border flex items-center justify-center shrink-0 transition-all duration-150"
        style={{
          background: checked ? '#111111' : '#FFFFFF',
          borderColor: checked ? '#111111' : '#D4D4D8',
          color: '#FFFFFF'
        }}
      >
        {checked && <Check size={10} weight="bold" aria-hidden="true" />}
      </span>
      {label && <span style={{ color: 'var(--lg-text-secondary)' }}>{label}</span>}
    </button>
  )
}
