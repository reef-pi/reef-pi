import React, { useEffect, useState } from 'react'
import PropTypes from 'prop-types'
import ThresholdGauge from '../primitives/ThresholdGauge'
import Sparkline from '../primitives/Sparkline'
import RangeSelector from '../primitives/RangeSelector'
import { useTimeSeries } from '../hooks/useTimeSeries'
import TelemetryStatus from './TelemetryStatus'

function delta (points) {
  if (!points || points.length < 2) return null
  const now = points[points.length - 1].v
  const hour = points[Math.max(0, points.length - Math.ceil(points.length / 24))].v
  return (now - hour).toFixed(1)
}

const ALERT_BORDER = {
  critical: 'var(--reefpi-color-error)',
  warn: 'var(--reefpi-color-warn)'
}

function alertRelTime (ts) {
  const s = Math.floor((Date.now() - ts) / 1000)
  if (s < 60) return s + 's'
  if (s < 3600) return Math.floor(s / 60) + 'm'
  return Math.floor(s / 3600) + 'h'
}

export default function TemperatureTile ({ metric = 'temperature.display', unit = '', label = '', safe, warn, critical, period = 60, alert, onAlertClick, watchEquipment }) {
  const [range, setRange] = useState('1d')
  const [hoverValue, setHoverValue] = useState(null)

  const { points, loading, error, refetch } = useTimeSeries({ metric, range, maxPoints: 120 })

  useEffect(() => {
    if (!watchEquipment) return
    const interval = 5000
    const stopPolling = watchEquipment(interval)
    const timer = setInterval(refetch, interval)
    return () => {
      clearInterval(timer)
      stopPolling()
    }
  }, [refetch, watchEquipment])

  const latest = points.length ? points[points.length - 1].v : null
  const display = hoverValue !== null ? hoverValue : latest
  const diff = delta(points)

  const alertBorder = alert ? (ALERT_BORDER[alert.severity] ?? ALERT_BORDER.warn) : null

  return (
    <>
      <style>{'\n        .reefpi-temperature-tile { min-height: 320px; }\n        @media (max-width: 480px) { .reefpi-temperature-tile { min-height: 260px; } }\n      '}</style>
      <div
        className='reefpi-temperature-tile col-md-8'
        style={{
          background: 'var(--reefpi-color-surface-elevated)',
          border: '1px solid var(--reefpi-color-border)',
          borderTop: alertBorder ? `3px solid ${alertBorder}` : '1px solid var(--reefpi-color-border)',
          borderRadius: 'var(--reefpi-radius-md)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          fontFamily: 'var(--reefpi-font-app)'
        }}
      >
        {/* ── Header ── */}
        <div style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0.75rem 1rem',
          borderBottom: '1px solid var(--reefpi-color-border)',
          flexShrink: 0
        }}
        >
          <span style={{ fontSize: '0.75rem', fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--reefpi-color-text-muted)' }}>
            Temperature
          </span>
          <RangeSelector value={range} onChange={setRange} scope='dashboard' compact />
        </div>

        {/* ── Body ── */}
        <div style={{ flex: '1 1 auto', display: 'flex', flexDirection: 'column', padding: '1rem', gap: '0.75rem', minHeight: 0 }}>

          {loading && !points.length && <LoadingSkeleton />}
          {!loading && error && !points.length && <ErrorState message={error} onRetry={refetch} />}
          {!loading && !error && !points.length && <EmptyState />}
          {points.length > 0 && (
            <>
              {label && (
                <div style={{ color: 'var(--reefpi-color-text-muted)', fontSize: '0.75rem' }}>{label}</div>
              )}

              {/* ThresholdGauge */}
              {(safe || warn || critical) && (
                <ThresholdGauge
                  value={display}
                  safe={safe}
                  warn={warn}
                  critical={critical}
                  unit={unit}
                  label={label}
                />
              )}

              {/* Numeric readout */}
              <div style={{ display: 'flex', alignItems: 'baseline', gap: '0.5rem' }}>
                <span style={{
                  fontSize: '3rem',
                  fontWeight: 500,
                  lineHeight: 1,
                  color: 'var(--reefpi-color-text)',
                  fontVariantNumeric: 'tabular-nums'
                }}
                >
                  {display !== null ? display.toFixed(1) : '—'}
                </span>
                <span style={{ fontSize: '1rem', color: 'var(--reefpi-color-text-muted)' }}>{unit}</span>
                {diff !== null && hoverValue === null && (
                  <span style={{
                    fontSize: '0.8rem',
                    color: parseFloat(diff) >= 0 ? 'var(--reefpi-color-warn)' : 'var(--reefpi-color-brand)',
                    fontVariantNumeric: 'tabular-nums'
                  }}
                  >
                    {parseFloat(diff) >= 0 ? '+' : ''}{diff} vs 1h ago
                  </span>
                )}
                {hoverValue !== null && (
                  <span style={{ fontSize: '0.8rem', color: 'var(--reefpi-color-text-muted)' }}>
                    scrubbing history
                  </span>
                )}
              </div>

              <TelemetryStatus points={points} period={period} loading={loading} error={error} onRetry={refetch} />

              {safe && (
                <div style={{ color: 'var(--reefpi-color-text-muted)', fontSize: '0.72rem', fontVariantNumeric: 'tabular-nums' }}>
                  Target {safe[0]}–{safe[1]} {unit}
                  {warn && <> · Alert {warn[0]}–{warn[1]} {unit}</>}
                </div>
              )}

              {/* Sparkline — fills remaining height */}
              <div style={{ flex: '1 1 auto', minHeight: '80px' }}>
                <Sparkline
                  points={points}
                  fill='gradient'
                  band={safe}
                  bandColor='var(--reefpi-color-band-safe)'
                  hover
                  onHover={pt => setHoverValue(pt ? pt.v : null)}
                  height={120}
                />
              </div>
            </>
          )}
        </div>

        {/* Inline alert footer */}
        {alert && (
          <button
            onClick={onAlertClick}
            aria-live='polite'
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.375rem',
              padding: '0.375rem 0.875rem',
              background: 'transparent',
              border: 'none',
              borderTop: `1px solid ${alertBorder}`,
              width: '100%',
              cursor: onAlertClick ? 'pointer' : 'default',
              fontFamily: 'var(--reefpi-font-app)',
              flexShrink: 0
            }}
          >
            <span style={{ fontSize: '0.72rem', color: alertBorder, flex: '1 1 auto', textAlign: 'left', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {alert.message}
            </span>
            {alert.at && (
              <span style={{ fontSize: '0.65rem', color: 'var(--reefpi-color-text-muted)', fontFamily: 'var(--reefpi-font-mono)', flexShrink: 0 }}>
                {alertRelTime(alert.at)}
              </span>
            )}
          </button>
        )}
      </div>
    </>
  )
}

function EmptyState () {
  return (
    <div
      style={{
        flex: '1 1 auto',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '0.5rem',
        color: 'var(--reefpi-color-text-muted)',
        textAlign: 'center'
      }}
    >
      <div style={{ fontSize: '0.9rem', fontWeight: 500, color: 'var(--reefpi-color-text)' }}>No temperature data yet</div>
      <div style={{ fontSize: '0.75rem', maxWidth: '18rem' }}>Telemetry will appear here after the next successful reading.</div>
    </div>
  )
}

function LoadingSkeleton () {
  const bar = h => ({
    height: h,
    borderRadius: 'var(--reefpi-radius-sm)',
    background: 'var(--reefpi-color-surface)',
    animation: 'reefpi-shimmer 1.4s infinite',
    backgroundSize: '200% 100%'
  })
  return (
    <>
      <style>{'@keyframes reefpi-shimmer{0%{background-position:200% 0}100%{background-position:-200% 0}}'}</style>
      <div style={bar('14px')} />
      <div style={{ ...bar('3rem'), width: '45%' }} />
      <div style={{ ...bar('120px'), flex: '1 1 auto' }} />
    </>
  )
}

function ErrorState ({ message, onRetry }) {
  return (
    <div style={{
      flex: '1 1 auto',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      gap: '0.75rem'
    }}
    >
      <div style={{
        padding: '0.5rem 0.75rem',
        background: 'var(--reefpi-color-error-bg)',
        border: '1px solid var(--reefpi-color-error-border)',
        borderRadius: 'var(--reefpi-radius-sm)',
        color: 'var(--reefpi-color-error)',
        fontSize: '0.8rem',
        textAlign: 'center'
      }}
      >
        {message}
      </div>
      {onRetry && (
        <button
          onClick={onRetry}
          style={{
            background: 'none',
            border: '1px solid var(--reefpi-color-border-strong)',
            borderRadius: 'var(--reefpi-radius-sm)',
            color: 'var(--reefpi-color-text)',
            fontSize: '0.8rem',
            padding: '0 1rem',
            minHeight: '44px',
            cursor: 'pointer',
            fontFamily: 'var(--reefpi-font-app)'
          }}
        >
          Retry
        </button>
      )}
    </div>
  )
}

TemperatureTile.propTypes = {
  metric: PropTypes.string,
  unit: PropTypes.string,
  label: PropTypes.string,
  safe: PropTypes.arrayOf(PropTypes.number),
  warn: PropTypes.arrayOf(PropTypes.number),
  critical: PropTypes.arrayOf(PropTypes.number),
  period: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
  alert: PropTypes.shape({ severity: PropTypes.string, message: PropTypes.string, at: PropTypes.number }),
  watchEquipment: PropTypes.func,
  onAlertClick: PropTypes.func
}
