const months = {
  Jan: 0,
  Feb: 1,
  Mar: 2,
  Apr: 3,
  May: 4,
  Jun: 5,
  Jul: 6,
  Aug: 7,
  Sep: 8,
  Oct: 9,
  Nov: 10,
  Dec: 11
}

export const ParseTimestamp = (v) => {
  // "Jul-08-23:38, 2022"
  const month = v.slice(0, 3)
  const day = v.slice(4, 6)
  const hours = v.slice(7, 9)
  const minutes = v.slice(10, 12)
  const year = v.slice(14, 18)
  return new Date(year, months[month], day, hours, minutes)
}

// teleTimeToISO turns a "Jul-08-23:38, 2022" display time, read in the
// browser's time zone, into an RFC 3339 time for the API. It returns null when
// the text is not in that format.
export const teleTimeToISO = (v) => {
  if (typeof v !== 'string' || !/^[A-Z][a-z]{2}-\d{2}-\d{2}:\d{2}, \d{4}$/.test(v.trim())) return null
  const text = v.trim()
  if (months[text.slice(0, 3)] === undefined) return null
  const d = ParseTimestamp(text)
  if (isNaN(d.getTime()) || d.getDate() !== Number(text.slice(4, 6)) ||
    d.getHours() !== Number(text.slice(7, 9)) || d.getMinutes() !== Number(text.slice(10, 12))) return null
  return d.toISOString()
}

export const filterToday = (readings) => {
  const today = new Date().toDateString()
  return readings.filter(r => ParseTimestamp(r.time).toDateString() === today)
}

export const timestampToEpoch = (v) => ParseTimestamp(v).getTime()

export const formatChartTime = (epoch) => {
  const d = new Date(epoch)
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0')
}

export const chartTickFormatter = samples => {
  const first = new Date(samples[0]?.ts)
  const last = new Date(samples[samples.length - 1]?.ts)
  const multipleDays = samples.length > 1 && first.toDateString() !== last.toDateString()
  const tickDate = new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: first.getFullYear() === last.getFullYear() ? undefined : 'numeric'
  })
  return ts => multipleDays ? tickDate.format(ts) + ' ' + formatChartTime(ts) : formatChartTime(ts)
}

// One date format on every chart (#3594): axis ticks are "19:23", or
// "Dec 30 19:23" across days (chartTickFormatter); a single moment, in a
// tooltip or a legend, is "Dec 31, 2026 19:23".
const eventDate = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', year: 'numeric' })

export const formatChartEvent = epoch =>
  Number.isFinite(epoch) ? eventDate.format(epoch) + ' ' + formatChartTime(epoch) : '—'
