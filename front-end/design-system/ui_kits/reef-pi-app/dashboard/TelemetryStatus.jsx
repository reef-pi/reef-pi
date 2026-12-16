import React from 'react'
import PropTypes from 'prop-types'
import i18n from 'utils/i18n'

const DEFAULT_PERIOD_SECONDS = 60

export function staleAfterMs (period) {
  const seconds = Number(period)
  return Math.max(Number.isFinite(seconds) && seconds > 0 ? seconds : DEFAULT_PERIOD_SECONDS, 1) * 2 * 1000
}

export function readingAgeMs (points, now = Date.now()) {
  if (!points?.length) return null
  const timestamp = Number(points[points.length - 1].t)
  if (!Number.isFinite(timestamp)) return null
  const milliseconds = timestamp < 100000000000 ? timestamp * 1000 : timestamp
  return Math.max(0, now - milliseconds)
}

export function formatReadingAge (ageMs) {
  if (ageMs == null) return ''
  const seconds = Math.floor(ageMs / 1000)
  if (seconds < 10) return i18n.t('dashboard:reading_just_now', { defaultValue: 'just now' })
  if (seconds < 60) return i18n.t('dashboard:reading_seconds_ago', { count: seconds, defaultValue: `${seconds}s ago` })
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return i18n.t('dashboard:reading_minutes_ago', { count: minutes, defaultValue: `${minutes}m ago` })
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return i18n.t('dashboard:reading_hours_ago', { count: hours, defaultValue: `${hours}h ago` })
  const days = Math.floor(hours / 24)
  return i18n.t('dashboard:reading_days_ago', { count: days, defaultValue: `${days}d ago` })
}

export default function TelemetryStatus ({ points, period, loading, error, now, onRetry }) {
  const age = readingAgeMs(points, now)
  if (age == null) return null

  const stale = age > staleAfterMs(period)
  const state = error ? 'error' : loading ? 'loading' : stale ? 'stale' : 'current'
  const labels = {
    error: i18n.t('dashboard:update_failed', { defaultValue: 'Update failed' }),
    loading: i18n.t('dashboard:updating', { defaultValue: 'Updating' }),
    stale: i18n.t('dashboard:stale', { defaultValue: 'Stale' }),
    current: i18n.t('dashboard:current', { defaultValue: 'Current' })
  }
  const color = state === 'error'
    ? 'var(--reefpi-color-error)'
    : state === 'stale'
      ? 'var(--reefpi-color-warn)'
      : 'var(--reefpi-color-text-muted)'

  return (
    <div
      data-testid='telemetry-status'
      data-state={state}
      aria-live='polite'
      style={{
        display: 'flex',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '0.3rem',
        color,
        fontSize: '0.72rem',
        fontVariantNumeric: 'tabular-nums'
      }}
    >
      <strong style={{ fontWeight: 600 }}>{labels[state]}</strong>
      <span aria-hidden='true'>·</span>
      <span>{i18n.t('dashboard:last_reading', { age: formatReadingAge(age), defaultValue: `Last reading ${formatReadingAge(age)}` })}</span>
      {error && onRetry && (
        <button
          type='button'
          onClick={onRetry}
          style={{
            border: 0,
            background: 'transparent',
            color: 'var(--reefpi-color-error)',
            cursor: 'pointer',
            font: 'inherit',
            fontWeight: 600,
            minHeight: '44px',
            padding: '0 0.25rem',
            textDecoration: 'underline',
            textUnderlineOffset: '0.15em'
          }}
        >
          {i18n.t('retry', { defaultValue: 'Retry' })}
        </button>
      )}
    </div>
  )
}

TelemetryStatus.propTypes = {
  points: PropTypes.arrayOf(PropTypes.shape({ t: PropTypes.number, v: PropTypes.number })),
  period: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
  loading: PropTypes.bool,
  error: PropTypes.string,
  now: PropTypes.number,
  onRetry: PropTypes.func
}
