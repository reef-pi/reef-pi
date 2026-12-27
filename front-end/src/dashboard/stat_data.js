import { apiPath } from 'redux/actions/api'
import { nonReduxRequest } from 'utils/ajax'

export const STAT_SOURCES = {
  temperature: { collection: 'tcs', options: 'tcs', label: 'capabilities:temperature', fallback: 'Temperature' },
  ph: { collection: 'phprobes', options: 'phs', label: 'capabilities:ph', fallback: 'pH' },
  ato: { collection: 'atos', options: 'atos', label: 'capabilities:ato', fallback: 'ATO' },
  timer: { collection: 'timers', options: 'timers', label: 'capabilities:timers', fallback: 'Timer' },
  macro: { collection: 'macros', options: 'macros', label: 'capabilities:macro', fallback: 'Macro' }
}

export function statSource (sourceId) {
  const [kind, ...parts] = typeof sourceId === 'string' ? sourceId.split(':') : []
  const id = parts.join(':')
  return id && Object.hasOwn(STAT_SOURCES, kind) ? { kind, id, ...STAT_SOURCES[kind] } : null
}

export function visibleStatSources (config) {
  const rows = Array.isArray(config?.grid_details) ? config.grid_details.slice(0, config.row) : []
  const cells = rows.flatMap(row => Array.isArray(row) ? row.slice(0, config.column) : [])
  return [...new Set(cells.filter(cell => cell?.type === 'stat' && statSource(cell.id)).map(cell => cell.id))].sort()
}

export const statPollPeriod = sourceId => statSource(sourceId)?.kind === 'macro' ? 5000 : 15000

function macroValue (runtime) {
  const value = ['idle', 'running', 'failed'].includes(runtime?.state) ? runtime.state : 'unknown'
  if (value === 'running' && Number.isInteger(runtime.step) && Number.isInteger(runtime.total) &&
      runtime.step > 0 && runtime.step <= runtime.total) {
    return { value, step: runtime.step, total: runtime.total, stepType: runtime.step_type, reverse: runtime.reverse === true }
  }
  return { value }
}

export async function readStat (sourceId, signal, request = nonReduxRequest) {
  const source = statSource(sourceId)
  if (!source) return { state: 'unconfigured' }
  const { kind, collection, id } = source
  const url = apiPath(collection, encodeURIComponent(id))
  const send = (url, method = 'GET') => request({ url, method, signal })
  let name
  const ready = data => ({ state: 'ready', name, checkedAt: Date.now(), ...data })
  try {
    const response = await send(url)
    if (response.status === 404) return { state: 'unconfigured' }
    if (!response.ok) return { state: 'failed' }
    const config = await response.json()
    if (typeof config?.name !== 'string') return { state: 'failed' }
    name = config.name
    if (kind === 'macro') return ready(macroValue(config.runtime))
    if (kind === 'timer') return ready({ value: config.enable === true ? 'enabled' : config.enable === false ? 'disabled' : 'unknown' })
    if (kind === 'ato' && !config.inlet) return { state: 'unconfigured', name }
    const reading = kind === 'ato'
      ? await send(apiPath('inlets', encodeURIComponent(config.inlet), 'read'), 'POST')
      : await send(url + '/read')
    if (!reading.ok) return { state: 'failed', name }
    const data = await reading.json()
    if (kind === 'ato') {
      return data === 0 || data === 1 ? ready({ value: data }) : { state: 'failed', name }
    }
    if (!Number.isFinite(data?.value)) return { state: 'failed', name }
    const unit = kind === 'temperature' ? (config.fahrenheit ? '°F' : '°C') : (config.chart?.unit || 'pH')
    return ready({ value: data.value, unit })
  } catch {
    return { state: 'failed', name }
  }
}

export function statView (sourceId, snapshot, now) {
  const source = statSource(sourceId)
  if (!source) return { state: 'unconfigured' }
  if (!snapshot) return { state: 'loading' }
  if (snapshot.state === 'unconfigured') return snapshot
  const last = snapshot.state === 'ready' ? snapshot : snapshot.last
  const stale = last && now - last.checkedAt >= 3 * statPollPeriod(sourceId)
  if (snapshot.state === 'ready' && !stale) return snapshot
  const state = stale ? 'stale' : 'failed'
  const metadata = { state, checkedAt: last?.checkedAt, ...(snapshot.name || last?.name ? { name: snapshot.name || last.name } : {}) }
  if (['ph', 'temperature'].includes(source.kind) && last) {
    return { ...metadata, value: last.value, unit: last.unit }
  }
  return metadata
}
