import { chartDomain } from './chart_domain'

describe('chartDomain', () => {
  it('keeps a configured range', () => {
    expect(chartDomain({ ymin: 74, ymax: 86 })).toEqual([74, 86])
    expect(chartDomain({ ymin: '6.5', ymax: '9' })).toEqual([6.5, 9])
  })

  it('fits the readings when the range is unset or not a range', () => {
    expect(chartDomain({ ymin: 0, ymax: 0 })).toEqual(['auto', 'auto'])
    expect(chartDomain({ ymin: 30, ymax: 20 })).toEqual(['auto', 'auto'])
    expect(chartDomain({ ymin: '', ymax: 'x' })).toEqual(['auto', 'auto'])
    expect(chartDomain(undefined)).toEqual(['auto', 'auto'])
  })
})
