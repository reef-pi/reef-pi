import React from 'react'
import i18next from 'i18next'
import { statSource, statView } from './stat_data'

function readingLabel (source, view) {
  const { value } = view
  if (typeof value === 'number') {
    if (source.kind === 'ato') {
      return value === 0
        ? i18next.t('dashboard:stat_low', { defaultValue: 'Low' })
        : i18next.t('dashboard:stat_full', { defaultValue: 'Full' })
    }
    return new Intl.NumberFormat(i18next.resolvedLanguage, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value)
  }
  switch (value) {
    case 'idle': return i18next.t('dashboard:stat_idle', { defaultValue: 'Idle' })
    case 'running': return i18next.t('dashboard:stat_running', { defaultValue: 'Running' })
    case 'failed': return i18next.t('dashboard:stat_last_run_failed', { defaultValue: 'Last run failed' })
    case 'enabled': return i18next.t('enabled')
    case 'disabled': return i18next.t('disabled')
    case 'unknown': return i18next.t('dashboard:stat_unknown', { defaultValue: 'Unknown' })
    default: return '—'
  }
}

function statusLabel (kind, view) {
  switch (view.state) {
    case 'loading': return i18next.t('dashboard:stat_loading', { defaultValue: 'Checking source…' })
    case 'unconfigured': return i18next.t('dashboard:stat_unconfigured', { defaultValue: 'Choose an available source in dashboard settings.' })
    case 'failed': return i18next.t('dashboard:stat_failed', { defaultValue: 'Refresh failed' })
    case 'stale': return i18next.t('dashboard:stat_stale', { defaultValue: 'Stale · refresh overdue' })
    default:
      if (kind === 'timer') return i18next.t('dashboard:stat_timer_execution', { defaultValue: 'Execution status unavailable' })
      if (kind === 'ato') return i18next.t('dashboard:stat_inlet', { defaultValue: 'Inlet value {{value}}', value: view.value })
      if (view.step) {
        const direction = view.reverse ? i18next.t('dashboard:stat_reverse', { defaultValue: 'Reverse' }) : null
        const step = i18next.t('dashboard:stat_step', { defaultValue: 'Step {{step}} of {{total}}', step: view.step, total: view.total })
        return [direction, step, view.stepType].filter(Boolean).join(' · ')
      }
      return null
  }
}

export default function StatPanel ({ sourceId, snapshot, now }) {
  const heading = React.useId()
  const source = statSource(sourceId)
  const view = statView(sourceId, snapshot, now)
  const status = statusLabel(source?.kind, view)
  const time = Number.isFinite(view.checkedAt) ? new Date(view.checkedAt) : null
  const name = view.name || (source
    ? i18next.t(source.label, { defaultValue: source.fallback })
    : i18next.t('dashboard:stat', { defaultValue: 'Stat' }))

  return (
    <section className='grid-cell reefpi-dashboard-stat' aria-labelledby={heading} data-state={view.state} data-testid='dashboard-stat'>
      <h2 id={heading}>{name}</h2>
      <p className='reefpi-dashboard-stat__value' data-testid='stat-value' aria-hidden={view.value === undefined || undefined}>
        {readingLabel(source, view)}
        {view.unit && <span className='reefpi-dashboard-stat__unit'> {view.unit}</span>}
      </p>
      <div className='reefpi-dashboard-stat__detail'>
        {status && <p>{status}</p>}
        {time && (
          <p>
            {view.state === 'ready'
              ? i18next.t('dashboard:stat_checked', { defaultValue: 'Last checked' })
              : i18next.t('dashboard:stat_last_success', { defaultValue: 'Last successful check' })}{' '}
            <time dateTime={time.toISOString()}>{time.toLocaleString(i18next.resolvedLanguage)}</time>
          </p>
        )}
      </div>
    </section>
  )
}
