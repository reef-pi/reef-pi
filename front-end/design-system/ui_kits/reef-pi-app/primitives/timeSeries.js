export const RANGE_MS = {
  '1h': 60 * 60 * 1000,
  '6h': 6 * 60 * 60 * 1000,
  '1d': 24 * 60 * 60 * 1000,
  '7d': 7 * 24 * 60 * 60 * 1000,
  '30d': 30 * 24 * 60 * 60 * 1000
}

const RANGE_LABELS = {
  '1h': '1 hour',
  '6h': '6 hours',
  '1d': '1 day',
  '7d': '7 days',
  '30d': '30 days'
}

const shortDate = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric'
})

const weekday = new Intl.DateTimeFormat(undefined, {
  weekday: 'short'
})

const fullDateTime = new Intl.DateTimeFormat(undefined, {
  weekday: 'short',
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit'
})

const number = new Intl.NumberFormat(undefined, {
  maximumFractionDigits: 2
})

function clockTime (epoch) {
  const date = new Date(epoch)
  return String(date.getHours()).padStart(2, '0') + ':' + String(date.getMinutes()).padStart(2, '0')
}

export function rangeWindow (range, now = Date.now()) {
  const duration = RANGE_MS[range] || RANGE_MS['1d']
  return [now - duration, now]
}

export function filterSeries (points = [], domain) {
  const [start, end] = domain
  return points
    .filter(point => Number.isFinite(point?.t) && Number.isFinite(point?.v) && point.t >= start && point.t <= end)
    .slice()
    .sort((a, b) => a.t - b.t)
}

export function timeTicks (domain, range, count = 5) {
  const [start, end] = domain
  const tickCount = Math.max(2, count)
  const step = (end - start) / (tickCount - 1)
  return Array.from({ length: tickCount }, (_, index) => index === tickCount - 1 ? end : Math.round(start + step * index))
}

export function formatTimeTick (epoch, range, domain) {
  const start = new Date(domain[0])
  const end = new Date(domain[1])
  const crossesDate = start.toDateString() !== end.toDateString()

  if (range === '1h' || range === '6h' || range === '1d') {
    return {
      primary: clockTime(epoch),
      secondary: crossesDate ? shortDate.format(epoch) : ''
    }
  }

  if (range === '7d') {
    return {
      primary: weekday.format(epoch),
      secondary: shortDate.format(epoch)
    }
  }

  return {
    primary: shortDate.format(epoch),
    secondary: start.getFullYear() === end.getFullYear() ? '' : String(new Date(epoch).getFullYear())
  }
}

export function formatTimeExtent (domain, range) {
  const label = RANGE_LABELS[range] || RANGE_LABELS['1d']
  return `Showing last ${label} · ${fullDateTime.format(domain[0])} – ${fullDateTime.format(domain[1])}`
}

export function formatSeriesPoint (point, unit = '') {
  const suffix = unit ? ` ${unit}` : ''
  return `${fullDateTime.format(point.t)} · ${number.format(point.v)}${suffix}`
}
