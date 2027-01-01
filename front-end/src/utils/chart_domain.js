import { configuredRange } from './configured_range'

// The Y axis range for a probe chart. A probe saved without a chart range
// has ymin and ymax both 0 (the default of the stored fields); passing
// [0, 0] to Recharts makes it fall back to [0, dataMax], which presses a
// tank at 24 °C against the top of the card (#3610). A range that isn't a
// valid [low, high] fits the axis to the readings instead.
export const chartDomain = chart => configuredRange(chart?.ymin, chart?.ymax) || ['auto', 'auto']
