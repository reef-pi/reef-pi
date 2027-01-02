import React from 'react'
import { timestampToEpoch, chartTickFormatter, formatChartEvent } from 'utils/timestamp'
import { ResponsiveContainer, Line, Tooltip, YAxis, XAxis, LineChart } from 'recharts'
import { fetchHealth } from './redux/actions/health'
import { connect } from 'react-redux'
import i18next from 'i18next'

const dayMs = 24 * 60 * 60 * 1000

function chartSamples (samples, trend) {
  // Older controllers stored an empty sample on every restart and zero for unavailable temperatures.
  const rows = (samples || [])
    .filter(row => row?.time && (row.memory || row.cpu || row.cpu_temp))
    .map(row => ({ ...row, ts: timestampToEpoch(row.time), cpu_temp: row.cpu_temp || null }))
    .filter(row => Number.isFinite(row.ts))
    .sort((a, b) => a.ts - b.ts)
  if (trend !== 'current' || !rows.length) return rows
  const cutoff = rows[rows.length - 1].ts - dayMs
  return rows.filter(row => row.ts > cutoff)
}

export class RawHealthChart extends React.Component {
  constructor (props) {
    super(props)
    this.state = {
      trend: this.props.trend !== undefined ? this.props.trend : 'current',
      timer: window.setInterval(props.fetchHealth, 60 * 1000)
    }
  }

  componentDidMount () {
    this.props.fetchHealth()
  }

  componentWillUnmount () {
    if (this.state && this.state.timer) {
      window.clearInterval(this.state.timer)
    }
  }

  render () {
    if (this.props.health_stats === undefined || this.props.health_stats.length <= 0) {
      return (<div />)
    }
    const healthStats = chartSamples(this.props.health_stats[this.state.trend], this.state.trend)
    const latest = healthStats[healthStats.length - 1]
    const series = [
      { key: 'cpu', name: i18next.t('health_chart:load', 'Load (5 min)'), unit: '', axis: 'left', color: 'success' },
      { key: 'memory', name: i18next.t('health_chart:memory', 'Memory'), unit: '%', axis: 'right', color: 'warn', dash: '6 3' },
      { key: 'cpu_temp', name: i18next.t('health_chart:temperature', 'CPU temperature'), unit: '°C', axis: 'temp', color: 'error', dash: '2 3' }
    ]
    const singlePoint = healthStats.length === 1
    return (
      <div className='reefpi-view'>
        <span className='h6'>{i18next.t('health_chart:cpu_memory')} ({i18next.t('health_chart:' + this.state.trend)})</span>
        <ResponsiveContainer
          height={this.props.height} width='100%' onResize={width => {
            if (this.state.compact !== (width < 420)) this.setState({ compact: width < 420 })
          }}
        >
          <LineChart data={healthStats}>
            {/* Each axis says its unit. A phone has room for one: memory, on the left (#3611). */}
            <YAxis hide={this.state.compact} yAxisId='left' orientation='left' stroke='var(--reefpi-color-success)' />
            <YAxis yAxisId='right' orientation={this.state.compact ? 'left' : 'right'} unit='%' width={this.state.compact ? 44 : 60} stroke='var(--reefpi-color-warn)' />
            <YAxis hide={this.state.compact} yAxisId='temp' orientation='right' unit='°C' stroke='var(--reefpi-color-error)' />
            {/* Space samples evenly so downtime cannot squeeze recent readings into one pixel. */}
            <XAxis dataKey='ts' type='category' tickFormatter={chartTickFormatter(healthStats)} minTickGap={16} />
            <Tooltip labelFormatter={formatChartEvent} />
            {series.map(({ key, name, unit, color, dash, axis }) => (
              <Line
                key={key} dataKey={key} name={name} unit={unit} yAxisId={axis}
                stroke={'var(--reefpi-color-' + color + ')'} strokeDasharray={dash}
                dot={key === 'cpu_temp' ? healthStats.filter(row => row.cpu_temp !== null).length === 1 : singlePoint}
                type='linear' isAnimationActive={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
        {latest && (
          // The latest sample: its time on one line, then one item per series,
          // each with its line's colour and dash, so the legend reads apart (#3594).
          <div className='health-chart-latest'>
            <time className='health-chart-latest__time' dateTime={new Date(latest.ts).toISOString()}>{formatChartEvent(latest.ts)}</time>
            <ul className='health-chart-legend'>
              {series.map(({ key, name, unit, dash, color }) => (
                <li key={key}>
                  <svg width='24' height='10' aria-hidden='true'>
                    <path d='M0 5h22' stroke={'var(--reefpi-color-' + color + ')'} strokeWidth='2' strokeDasharray={dash} />
                  </svg>
                  <span>{name}</span>
                  <strong>{Number.isFinite(latest[key]) ? String(latest[key]) + unit : '—'}</strong>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    )
  }
}

const mapStateToProps = (state) => {
  return { health_stats: state.health_stats }
}

const mapDispatchToProps = (dispatch) => {
  return { fetchHealth: () => dispatch(fetchHealth()) }
}
const HealthChart = connect(mapStateToProps, mapDispatchToProps)(RawHealthChart)
export default HealthChart
