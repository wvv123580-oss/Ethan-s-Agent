import React from 'react'
import { Warning } from '@phosphor-icons/react'
import { useTranslation } from 'react-i18next'
import type { ApprovalRequest } from '../../../shared/types/agent'
import { useAppStore } from '../../stores/appStore'

interface ApprovalCardProps {
  request: ApprovalRequest
}

export const ApprovalCard: React.FC<ApprovalCardProps> = ({ request }) => {
  const { t } = useTranslation()
  const respondApproval = useAppStore((state) => state.respondApproval)

  return (
    <div
      className="lg-approval-enter rounded-2xl border p-4 space-y-3"
      style={{ background: '#FFFDF8', borderColor: 'rgba(217, 119, 6, 0.45)' }}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            className="w-6 h-6 rounded-full flex items-center justify-center shrink-0 lg-pulse-dot"
            style={{ background: 'var(--lg-warning-soft)', color: 'var(--lg-warning)' }}
          >
            <Warning size={13} weight="bold" aria-hidden="true" />
          </span>
          <span className="text-xs font-semibold" style={{ color: 'var(--lg-text-primary)' }}>
            {request.title}
          </span>
        </div>
        <span
          className="text-xs px-2.5 py-0.5 rounded-full font-medium"
          style={{ background: 'var(--lg-warning-soft)', color: 'var(--lg-warning)' }}
        >
          {request.isOutsideWorkspace ? '越界路径' : t('approvalRequired')}
        </span>
      </div>

      <div
        className="rounded-xl border px-3.5 py-2.5 space-y-1"
        style={{ background: 'var(--lg-content-subtle)', borderColor: 'var(--lg-border-hairline)' }}
      >
        <div className="ea-mono text-xs break-all" style={{ color: 'var(--lg-text-primary)' }}>
          {request.command ? (
            <>
              <span style={{ color: 'var(--lg-blue)' }}>PS&gt; </span>
              {request.command}
            </>
          ) : (
            request.detail
          )}
        </div>
        {request.cwd && (
          <div className="ea-mono text-xs" style={{ color: 'var(--lg-text-muted)' }}>
            cwd: {request.cwd}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void respondApproval(request.id, 'allow_once')}
            className="ea-focus lg-blue-btn h-8 px-3.5 rounded-full text-xs font-medium cursor-pointer"
          >
            {t('approveOnce')}
          </button>
          {request.commandPrefix && (
            <button
              type="button"
              onClick={() =>
                void respondApproval(request.id, 'allow_prefix', request.commandPrefix)
              }
              className="ea-focus lg-interactive h-8 px-3.5 rounded-full border text-xs font-medium cursor-pointer hover:bg-orange-50/70"
              style={{
                borderColor: 'var(--lg-border-blue)',
                background: '#FFFFFF',
                color: 'var(--lg-blue)'
              }}
            >
              {t('approvePrefix')} {request.commandPrefix}
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={() => void respondApproval(request.id, 'reject')}
          className="ea-focus lg-interactive h-8 px-3 rounded-full text-xs font-medium cursor-pointer hover:bg-red-50"
          style={{ color: 'var(--lg-danger)' }}
        >
          {t('reject')}
        </button>
      </div>
    </div>
  )
}
