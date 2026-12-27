import React, { useCallback, useEffect, useId, useRef, useState } from 'react'
import PropTypes from 'prop-types'
import { formatSeriesPoint, formatTimeTick, timeTicks } from './timeSeries'

/** Normalise input: [{t,v}] or [number] → [{t, v}] */
function normalise (points) {
  if (!points || points.length === 0) return []
  if (typeof points[0] === 'number') {
    return points.map((v, i) => ({ t: i, v }))
  }
  return points
}

/** Map data coords → SVG pixel coords */
function project (pts, width, height, padding, xDomain) {
  const vs = pts.map(p => p.v)
  const ts = pts.map(p => p.t)
  const minV = Math.min(...vs); const maxV = Math.max(...vs)
  const minT = xDomain ? xDomain[0] : Math.min(...ts)
  const maxT = xDomain ? xDomain[1] : Math.max(...ts)
  const rangeV = maxV - minV
  const rangeT = maxT - minT || 1
  const W = width - padding.left - padding.right
  const H = height - padding.top - padding.bottom
  return pts.map(p => ({
    ...p,
    x: padding.left + ((p.t - minT) / rangeT) * W,
    y: rangeV === 0
      ? padding.top + H / 2
      : padding.top + (1 - (p.v - minV) / rangeV) * H
  }))
}

/** Band y-range in SVG pixel space */
function bandY (band, pts, height, padding) {
  const vs = pts.map(p => p.v)
  const minV = Math.min(...vs); const maxV = Math.max(...vs)
  const rangeV = maxV - minV || 1
  const H = height - padding.top - padding.bottom
  const top = padding.top + (1 - (band[1] - minV) / rangeV) * H
  const bot = padding.top + (1 - (band[0] - minV) / rangeV) * H
  return { top: Math.max(padding.top, top), bot: Math.min(height - padding.bottom, bot) }
}

function polylinePoints (projected) {
  return projected.map(p => `${p.x},${p.y}`).join(' ')
}

function formatLabel (pt, unit) {
  if (typeof pt.t === 'number' && pt.t < 1e9) return `i=${pt.t}: ${pt.v}`
  return formatSeriesPoint(pt, unit)
}

const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 })

export default function Sparkline ({
  points = [],
  stroke = 'var(--reefpi-color-brand)',
  fill = 'none',
  band,
  bandColor = 'var(--reefpi-color-band-safe)',
  hover = false,
  onHover,
  height = 60,
  axes = false,
  xDomain,
  range = '1d',
  unit = '',
  ariaLabel = 'Sparkline chart'
}) {
  const uid = useId().replace(/:/g, '')
  const gradId = `sg-${uid}`
  const clipId = `sc-${uid}`

  const svgRef = useRef(null)
  const [width, setWidth] = useState(300)
  const [activeIdx, setActiveIdx] = useState(null)

  // Measure SVG width on mount and resize
  useEffect(() => {
    if (!svgRef.current) return
    const ro = new window.ResizeObserver(entries => {
      const w = entries[0]?.contentRect.width
      if (w > 0) setWidth(w)
    })
    ro.observe(svgRef.current)
    setWidth(svgRef.current.getBoundingClientRect().width || 300)
    return () => ro.disconnect()
  }, [])

  const normalised = normalise(points)
  if (normalised.length === 0) return null

  const padding = axes
    ? { left: 52, right: 12, top: 12, bottom: 38 }
    : { left: 0, right: 0, top: 4, bottom: 4 }
  const projected = project(normalised, width, height, padding, xDomain)

  const activatePoint = useCallback((index) => {
    setActiveIdx(index)
    if (onHover) onHover(normalised[index])
  }, [normalised, onHover])

  // Pointer move → nearest point by x distance
  const handlePointerMove = useCallback(e => {
    if (!hover || !svgRef.current) return
    const rect = svgRef.current.getBoundingClientRect()
    const mx = e.clientX - rect.left
    let best = 0; let bestD = Infinity
    projected.forEach((p, i) => {
      const d = Math.abs(p.x - mx)
      if (d < bestD) { bestD = d; best = i }
    })
    activatePoint(best)
  }, [hover, projected, activatePoint])

  const handlePointerLeave = useCallback(() => {
    setActiveIdx(null)
  }, [])

  // Keyboard navigation
  const handleKeyDown = useCallback(e => {
    if (!hover) return
    if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) return

    const cur = activeIdx ?? 0
    let next = cur
    if (e.key === 'ArrowRight') next = Math.min(cur + 1, normalised.length - 1)
    if (e.key === 'ArrowLeft') next = Math.max(cur - 1, 0)
    if (e.key === 'Home') next = 0
    if (e.key === 'End') next = normalised.length - 1

    activatePoint(next)
    e.preventDefault()
  }, [hover, activeIdx, normalised.length, activatePoint])

  const linePath = `M ${projected.map(p => `${p.x} ${p.y}`).join(' L ')}`
  const areaPath = fill === 'gradient'
    ? `${linePath} L ${projected[projected.length - 1].x} ${height - padding.bottom} L ${projected[0].x} ${height - padding.bottom} Z`
    : null

  const activePt = activeIdx !== null ? projected[activeIdx] : null

  const bandRect = band && band.length === 2 ? bandY(band, normalised, height, padding) : null
  const valueMin = Math.min(...normalised.map(point => point.v))
  const valueMax = Math.max(...normalised.map(point => point.v))
  const yTicks = valueMin === valueMax ? [valueMin] : [valueMax, (valueMin + valueMax) / 2, valueMin]
  const xTicks = axes && xDomain ? timeTicks(xDomain, range, width < 480 ? 3 : 5) : []
  const plotWidth = width - padding.left - padding.right
  const plotHeight = height - padding.top - padding.bottom

  return (
    <svg
      ref={svgRef}
      width='100%'
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio='none'
      role='img'
      aria-label={ariaLabel}
      tabIndex={hover ? 0 : undefined}
      onPointerMove={hover ? handlePointerMove : undefined}
      onPointerDown={hover ? handlePointerMove : undefined}
      onPointerLeave={hover ? handlePointerLeave : undefined}
      onKeyDown={hover ? handleKeyDown : undefined}
      style={{ display: 'block', overflow: 'visible', outline: 'none', touchAction: hover ? 'pan-y' : undefined }}
    >
      <defs>
        {fill === 'gradient' && (
          <linearGradient id={gradId} x1='0' y1='0' x2='0' y2='1'>
            <stop offset='0%' stopColor={stroke} stopOpacity='0.4' />
            <stop offset='100%' stopColor={stroke} stopOpacity='0' />
          </linearGradient>
        )}
        <clipPath id={clipId}>
          <rect x={padding.left} y={padding.top} width={plotWidth} height={plotHeight} />
        </clipPath>
      </defs>

      {axes && xDomain && (
        <g aria-hidden='true'>
          <line
            data-axis='y'
            x1={padding.left} y1={padding.top}
            x2={padding.left} y2={height - padding.bottom}
            stroke='var(--reefpi-color-border-strong)'
          />
          <line
            data-axis='x'
            x1={padding.left} y1={height - padding.bottom}
            x2={width - padding.right} y2={height - padding.bottom}
            stroke='var(--reefpi-color-border-strong)'
          />
          {yTicks.map((tick, index) => {
            const y = valueMin === valueMax
              ? padding.top + plotHeight / 2
              : padding.top + ((valueMax - tick) / (valueMax - valueMin)) * plotHeight
            return (
              <g key={`y-${tick}-${index}`} data-y-tick={tick}>
                <line
                  x1={padding.left - 4} y1={y}
                  x2={width - padding.right} y2={y}
                  stroke='var(--reefpi-color-border)'
                  strokeDasharray={index === 1 ? '2 3' : undefined}
                />
                <text
                  x={padding.left - 7}
                  y={y + 3}
                  textAnchor='end'
                  fontSize='10'
                  fontFamily='var(--reefpi-font-mono)'
                  fill='var(--reefpi-color-text-muted)'
                >
                  {number.format(tick)} {unit}
                </text>
              </g>
            )
          })}
          {xTicks.map((tick, index) => {
            const x = padding.left + ((tick - xDomain[0]) / (xDomain[1] - xDomain[0])) * plotWidth
            const label = formatTimeTick(tick, range, xDomain)
            return (
              <g key={`x-${tick}`}>
                <line
                  x1={x} y1={height - padding.bottom}
                  x2={x} y2={height - padding.bottom + 4}
                  stroke='var(--reefpi-color-border-strong)'
                />
                <text
                  x={x}
                  y={height - padding.bottom + 14}
                  textAnchor={index === 0 ? 'start' : index === xTicks.length - 1 ? 'end' : 'middle'}
                  fontSize='10'
                  fontFamily='var(--reefpi-font-mono)'
                  fill='var(--reefpi-color-text-muted)'
                >
                  <tspan x={x}>{label.primary}</tspan>
                  {label.secondary && <tspan x={x} dy='11'>{label.secondary}</tspan>}
                </text>
              </g>
            )
          })}
        </g>
      )}

      {/* Threshold band */}
      {bandRect && (
        <rect
          x='0'
          y={bandRect.top}
          width={width}
          height={Math.max(0, bandRect.bot - bandRect.top)}
          fill={bandColor}
          opacity='0.5'
          clipPath={`url(#${clipId})`}
        />
      )}

      {/* Gradient fill area */}
      {areaPath && (
        <path
          d={areaPath}
          fill={`url(#${gradId})`}
          clipPath={`url(#${clipId})`}
        />
      )}

      {/* Line */}
      <polyline
        points={polylinePoints(projected)}
        fill='none'
        stroke={stroke}
        strokeWidth='1.5'
        strokeLinejoin='round'
        strokeLinecap='round'
        clipPath={`url(#${clipId})`}
      />

      {/* Crosshair + tooltip */}
      {hover && activePt && (
        <g>
          {/* Vertical dashed crosshair */}
          <line
            x1={activePt.x} y1='0'
            x2={activePt.x} y2={height}
            stroke='var(--reefpi-color-text-muted)'
            strokeWidth='1'
            strokeDasharray='3 3'
          />
          {/* Point circle */}
          <circle
            cx={activePt.x}
            cy={activePt.y}
            r='4'
            fill='var(--reefpi-color-surface-elevated)'
            stroke={stroke}
            strokeWidth='2'
          />
          {/* Tooltip */}
          <TooltipLabel
            x={activePt.x}
            y={activePt.y}
            label={formatLabel(normalised[activeIdx], unit)}
            width={width}
            height={height}
          />
        </g>
      )}

      {/* Focus ring when keyboard-navigating */}
      {hover && activeIdx !== null && document.activeElement === svgRef.current && (
        <rect
          x='1' y='1' width={width - 2} height={height - 2}
          fill='none'
          stroke='var(--reefpi-color-focus)'
          strokeWidth='2'
          rx='4'
        />
      )}
    </svg>
  )
}

/** Small SVG tooltip that flips left/right to stay in bounds */
function TooltipLabel ({ x, y, label, width, height }) {
  const PAD = 6; const H = 34; const CHAR_W = 6.5
  const lines = label.split(' · ')
  const tw = Math.min(width - 4, Math.max(...lines.map(line => line.length)) * CHAR_W + PAD * 2)
  const flipRight = x + tw + 8 > width
  const tx = Math.max(2, Math.min(width - tw - 2, flipRight ? x - tw - 8 : x + 8))
  const ty = Math.max(H / 2 + 2, Math.min(y - H / 2, height - H - 2))

  return (
    <g>
      <rect
        x={tx} y={ty}
        width={tw} height={H}
        rx='3'
        fill='var(--reefpi-color-surface-elevated)'
        stroke='var(--reefpi-color-border)'
        strokeWidth='1'
      />
      <text
        x={tx + PAD}
        y={ty + 13}
        fontSize='10'
        fontFamily='var(--reefpi-font-mono)'
        fill='var(--reefpi-color-text)'
      >
        {lines.map((line, index) => (
          <tspan key={line} x={tx + PAD} dy={index === 0 ? 0 : 13}>{line}</tspan>
        ))}
      </text>
    </g>
  )
}

Sparkline.propTypes = {
  points: PropTypes.oneOfType([
    PropTypes.arrayOf(PropTypes.number),
    PropTypes.arrayOf(PropTypes.shape({ t: PropTypes.any, v: PropTypes.number }))
  ]),
  stroke: PropTypes.string,
  fill: PropTypes.oneOf(['none', 'gradient']),
  band: PropTypes.arrayOf(PropTypes.number),
  bandColor: PropTypes.string,
  hover: PropTypes.bool,
  onHover: PropTypes.func,
  height: PropTypes.number,
  axes: PropTypes.bool,
  xDomain: PropTypes.arrayOf(PropTypes.number),
  range: PropTypes.string,
  unit: PropTypes.string,
  ariaLabel: PropTypes.string
}
