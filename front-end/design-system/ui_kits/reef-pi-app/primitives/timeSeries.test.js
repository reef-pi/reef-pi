import {
  RANGE_MS,
  filterSeries,
  formatSeriesPoint,
  formatTimeExtent,
  formatTimeTick,
  rangeWindow,
  timeTicks
} from './timeSeries'

describe('detail time-series helpers', () => {
  const now = new Date(2026, 11, 27, 15, 30).getTime()

  it.each([
    ['1h', 3600000],
    ['6h', 21600000],
    ['1d', 86400000],
    ['7d', 604800000],
    ['30d', 2592000000]
  ])('maps %s to its complete visible domain', (range, duration) => {
    expect(RANGE_MS[range]).toBe(duration)
    expect(rangeWindow(range, now)).toEqual([now - duration, now])
  })

  it('falls back to one day for an unknown range', () => {
    expect(rangeWindow('bogus', now)).toEqual([now - 86400000, now])
  })

  it('filters malformed and out-of-window samples without inventing values', () => {
    const domain = [1000, 2000]
    const points = [
      { t: 1900, v: 8.2 },
      { t: 500, v: 7.9 },
      { t: 1000, v: 8 },
      { t: 1500, v: null },
      { t: NaN, v: 8.1 },
      { t: 2000, v: 8.3 }
    ]

    expect(filterSeries(points, domain)).toEqual([
      { t: 1000, v: 8 },
      { t: 1900, v: 8.2 },
      { t: 2000, v: 8.3 }
    ])
  })

  it.each(['1h', '6h', '1d', '7d', '30d'])('builds bounded ticks for %s', range => {
    const domain = rangeWindow(range, now)
    const ticks = timeTicks(domain, range, 5)

    expect(ticks).toHaveLength(5)
    expect(ticks[0]).toBe(domain[0])
    expect(ticks[4]).toBe(domain[1])
    expect(ticks.every((tick, index) => index === 0 || tick > ticks[index - 1])).toBe(true)
  })

  it('uses time for short windows and weekday/date for long windows', () => {
    const shortDomain = [
      new Date(2026, 10, 30, 23, 30).getTime(),
      new Date(2026, 11, 1, 0, 30).getTime()
    ]
    const short = formatTimeTick(shortDomain[0], '1h', shortDomain)
    expect(short.primary).toBe('23:30')
    expect(short.secondary).toMatch(/Nov 30/)

    const week = formatTimeTick(new Date(2026, 11, 27, 15, 30).getTime(), '7d', rangeWindow('7d', now))
    expect(week.primary).toMatch(/Sun/)
    expect(week.secondary).toMatch(/Dec 27/)

    const month = formatTimeTick(new Date(2026, 11, 27, 15, 30).getTime(), '30d', rangeWindow('30d', now))
    expect(month.primary).toMatch(/Dec 27/)
  })

  it('describes the selected extent with full local dates and times', () => {
    const text = formatTimeExtent(rangeWindow('1d', now), '1d')

    expect(text).toContain('Showing last 1 day')
    expect(text).toMatch(/Dec/)
    expect(text).toMatch(/2026/)
    expect(text).toMatch(/3:30/)
  })

  it('formats tooltip content with weekday, date, time, value, and unit', () => {
    const text = formatSeriesPoint({ t: now, v: 78.25 }, '°F')

    expect(text).toMatch(/Sun/)
    expect(text).toMatch(/Dec/)
    expect(text).toMatch(/27/)
    expect(text).toMatch(/2026/)
    expect(text).toMatch(/3:30/)
    expect(text).toContain('78.25 °F')
  })
})
