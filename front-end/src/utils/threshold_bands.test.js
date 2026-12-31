import { thresholdBands } from './threshold_bands'

const span = bands => bands.map(b => [b.y1, b.y2, b.color.replace('var(--reefpi-color-band-', '').replace(')', '')])

describe('thresholdBands', () => {
  it('returns no bands without a range', () => {
    expect(thresholdBands(null, null)).toEqual([])
  })

  it('draws only the control range, leaving the rest of the chart unfilled', () => {
    expect(span(thresholdBands([76, 80], null))).toEqual([[76, 80, 'safe']])
  })

  it('draws warn bands where the alert range is wider than the control range', () => {
    expect(span(thresholdBands([76, 80], [74, 82]))).toEqual([
      [74, 76, 'warn'], [76, 80, 'safe'], [80, 82, 'warn']
    ])
  })

  it('skips a warn band the alert range does not widen', () => {
    expect(span(thresholdBands([76, 80], [76, 84]))).toEqual([[76, 80, 'safe'], [80, 84, 'warn']])
  })

  it('uses the alert range as the safe band without a control range', () => {
    expect(span(thresholdBands(null, [74, 82]))).toEqual([[74, 82, 'safe']])
  })

  it('accepts ranges given high to low', () => {
    expect(span(thresholdBands([80, 76], null))).toEqual([[76, 80, 'safe']])
  })
})
