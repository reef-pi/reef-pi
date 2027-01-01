import { historyStatus } from './history_status'
import React from 'react'
import { chartTickFormatter, formatChartEvent, timestampToEpoch } from 'utils/timestamp'
import { ResponsiveContainer, Tooltip, YAxis, XAxis, LineChart, Line, ReferenceLine } from 'recharts'
import { fetchProbeReadings } from 'redux/actions/phprobes'
import { connect } from 'react-redux'
import { TwoDecimalParse } from 'utils/two_decimal_parse'

class chart extends React.Component {
  componentDidMount () {
    if (this.props.config !== undefined) {
      this.props.fetchProbeReadings(this.props.probe_id)
      const timer = window.setInterval(() => {
        this.props.fetchProbeReadings(this.props.probe_id)
      }, 10 * 1000)
      this.setState({ timer })
    }
  }

  componentDidUpdate (prevProps) {
    if (prevProps.config === undefined && this.props.config !== undefined) {
      this.props.fetchProbeReadings(this.props.probe_id)
      const timer = window.setInterval(() => {
        this.props.fetchProbeReadings(this.props.probe_id)
      }, 10 * 1000)
      this.setState({ timer })
    }
  }

  componentWillUnmount () {
    if (this.state && this.state.timer) {
      window.clearInterval(this.state.timer)
    }
  }

  render () {
    if (this.props.config === undefined) {
      return (<div />)
    }
    const { config, readings, historyError } = this.props
    const historical = this.props.type === 'historical'
    const cutoff = historical ? -Infinity : new Date().setHours(0, 0, 0, 0)
    const rows = readings?.[this.props.type]
    const metrics = (Array.isArray(rows) ? rows : [])
      .filter(row => Number.isFinite(row?.value))
      .map(row => ({
        ...row,
        ts: Number.isFinite(row.time_ms) ? row.time_ms : (typeof row.time === 'string' ? timestampToEpoch(row.time) : NaN)
      }))
      .filter(row => Number.isFinite(row.ts) && Math.abs(row.ts) <= 8640000000000000 && row.ts >= cutoff)
      .sort((a, b) => a.ts - b.ts)
    if (!metrics.length) {
      return (
        <div className='reefpi-view'>
          <span className='h6'>{config.name}</span>
          <p className='reefpi-dashboard-cell__empty' role='status'>{historyStatus(config, readings, historyError)}</p>
        </div>
      )
    }
    const latest = metrics[metrics.length - 1]
    const current = TwoDecimalParse(latest.value)
    const age = Date.now() - latest.ts
    const dated = historical || config.enable === false || historyError || age < -60000 || age > (2 * (config.period || 60) + 60) * 1000
    const recorded = dated ? ' · ' + formatChartEvent(latest.ts) : ''
    const c = this.props.config.chart
    const notify = this.props.config.notify
    const showMin = notify && notify.enable && notify.min > 0
    const showMax = notify && notify.enable && notify.max > 0
    return (
      <div className='reefpi-view'>
        <span className='h6'>
          {this.props.config.name} ({current} {c.unit}){recorded}
          {historyError && <span role='status'> — {historyStatus(config, readings, historyError)}</span>}
        </span>
        <ResponsiveContainer height={this.props.height}>
          <LineChart data={metrics}>
            <Line dataKey='value' stroke={c.color} isAnimationActive={false} dot={false} />
            <XAxis dataKey='ts' type='number' scale='time' domain={['auto', 'auto']} tickFormatter={chartTickFormatter(metrics)} />
            <Tooltip labelFormatter={formatChartEvent} formatter={(value, name) => [TwoDecimalParse(value), c.unit]} />
            <YAxis dataKey='value' domain={[c.ymin, c.ymax]} />
            {showMin && (
              <ReferenceLine
                y={notify.min}
                stroke='orange'
                strokeDasharray='4 2'
                label={{ value: `Min: ${notify.min}`, position: 'insideBottomRight', fontSize: 11, fill: 'orange' }}
              />
            )}
            {showMax && (
              <ReferenceLine
                y={notify.max}
                stroke='orange'
                strokeDasharray='4 2'
                label={{ value: `Max: ${notify.max}`, position: 'insideTopRight', fontSize: 11, fill: 'orange' }}
              />
            )}
          </LineChart>
        </ResponsiveContainer>
      </div>
    )
  }
}

const mapStateToProps = (state, ownProps) => {
  return {
    config: state.phprobes.find((p) => p.id === ownProps.probe_id),
    historyError: state.ph_history_errors?.[ownProps.probe_id],
    readings: state.ph_readings[ownProps.probe_id]
  }
}

const mapDispatchToProps = (dispatch) => {
  return {
    fetchProbeReadings: (id) => dispatch(fetchProbeReadings(id))
  }
}

const Chart = connect(mapStateToProps, mapDispatchToProps)(chart)
export { chart as RawPhChart }
export default Chart
