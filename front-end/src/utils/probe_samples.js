import { timestampToEpoch } from './timestamp'

export function probeSamples (rows, cutoff) {
  const points = []
  let invalid = false
  for (const row of Array.isArray(rows) ? rows : []) {
    const t = Number.isFinite(row?.time_ms)
      ? row.time_ms
      : (typeof row?.time === 'string' ? timestampToEpoch(row.time) : NaN)
    if (t < cutoff) continue
    if (!Number.isFinite(t) || Math.abs(t) > 8640000000000000 || !Number.isFinite(row?.value)) {
      invalid = true
      continue
    }
    points.push({ t, v: row.value })
  }
  return { points: points.sort((a, b) => a.t - b.t), invalid }
}
