import { probeSamples } from './probe_samples'

it('keeps zero and signed readings without coercing bad samples', () => {
  const time = 'Dec-15-12:00, 2026'
  const rows = [0, null, '7', NaN, Infinity, -32768].map(value => ({ time, value }))
  const result = probeSamples([...rows, null, { time: 4, value: 9 }], 0)
  expect(result.invalid).toBe(true)
  expect(result.points.map(p => p.v)).toEqual([0, -32768])
})
