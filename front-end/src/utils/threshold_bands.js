// Horizontal bands for a chart's value axis. The control range is drawn as
// the safe band and, when the alert range is wider, the gap between them as
// warn bands, like ThresholdGauge's track. Nothing is drawn outside: a
// narrow range would otherwise paint most of the chart critical, and the
// chart would read as an alarm while the reading is in range.
const SAFE = 'var(--reefpi-color-band-safe)'
const WARN = 'var(--reefpi-color-band-warn)'

const ordered = range => range && (range[0] <= range[1] ? range : [range[1], range[0]])

export function thresholdBands (safe, warn) {
  const s = ordered(safe)
  const w = ordered(warn)
  if (!s) return w ? [{ key: 'safe', y1: w[0], y2: w[1], color: SAFE }] : []
  const bands = []
  if (w && w[0] < s[0]) bands.push({ key: 'warn-low', y1: w[0], y2: s[0], color: WARN })
  bands.push({ key: 'safe', y1: s[0], y2: s[1], color: SAFE })
  if (w && w[1] > s[1]) bands.push({ key: 'warn-high', y1: s[1], y2: w[1], color: WARN })
  return bands
}
