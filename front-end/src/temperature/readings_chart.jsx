import React from 'react'
import { Tooltip, Area, YAxis, XAxis, AreaChart, ReferenceArea, ResponsiveContainer } from 'recharts'
import { fetchTCUsage } from '../redux/actions/tcs'
import { connect } from 'react-redux'
import { TwoDecimalParse } from 'utils/two_decimal_parse'
import { timestampToEpoch, chartTickFormatter, formatChartEvent } from 'utils/timestamp'
import { configuredRange } from 'utils/configured_range'
import { thresholdBands } from 'utils/threshold_bands'

export class RawReadingsChart extends React.Component {
  componentDidMount () {
    if (this.props.config !== undefined) {
      this.props.fetch(this.props.sensor_id)
      const timer = window.setInterval(() => { this.props.fetch(this.props.sensor_id) }, 10 * 1000)
      this.setState({ timer })
    }
  }

  componentDidUpdate (prevProps) {
    if (prevProps.config === undefined && this.props.config !== undefined) {
      this.props.fetch(this.props.sensor_id)
      const timer = window.setInterval(() => { this.props.fetch(this.props.sensor_id) }, 10 * 1000)
      this.setState({ timer })
    }
  }

  componentWillUnmount () {
    if (this.state && this.state.timer) {
      window.clearInterval(this.state.timer)
    }
  }

  render () {
    if (this.props.usage === undefined) {
      return (<div />)
    }
    if (this.props.config === undefined) {
      return (<div />)
    }
    const c = this.props.config.chart
    const unit = this.props.config.fahrenheit ? '°F' : '°C'
    const samples = (this.props.usage.current || [])
      .filter(r => r && typeof r.time === 'string' && Number.isFinite(r.value))
      .map(r => ({ ...r, ts: timestampToEpoch(r.time) }))
      .filter(r => Number.isFinite(r.ts))
      .sort((a, b) => a.ts - b.ts)
    const latest = samples[samples.length - 1]
    if (!latest) {
      return (
        <div className='reefpi-view'>
          <span className='h6'>{this.props.config.name}</span>
          <p className='reefpi-dashboard-cell__empty'>No temperature readings yet</p>
        </div>
      )
    }
    // Keep the last recorded day visible when the probe is offline or midnight passes.
    const readings = samples.filter(r => r.ts > latest.ts - 86400000)
    const stale = Date.now() - latest.ts > (2 * (this.props.config.period || 60) + 60) * 1000
    const value = TwoDecimalParse(latest.value) + ' ' + unit
    // The configured colour is only the line's: state is shown by the bands
    // behind it, the same ranges the probe's gauge uses.
    const probe = this.props.config
    const bands = thresholdBands(
      probe.control === false ? null : configuredRange(probe.min, probe.max),
      probe.notify?.enable ? configuredRange(probe.notify.min, probe.notify.max) : null
    )
    const label = stale ? 'Last recorded ' + value + ' · ' + formatChartEvent(latest.ts) : value

    return (
      <div className='reefpi-view'>
        <span className='h6'>{this.props.config.name} — {label}</span>
        <ResponsiveContainer height={this.props.height} width='100%'>
          <AreaChart data={readings}>
            {bands.map(band => (
              <ReferenceArea
                key={band.key}
                y1={band.y1}
                y2={band.y2}
                fill={band.color}
                fillOpacity={1}
                stroke='none'
                ifOverflow='hidden'
              />
            ))}
            <YAxis dataKey='value' allowDecimals='false' domain={[c.ymin, c.ymax]} />
            <XAxis dataKey='ts' type='number' scale='time' domain={['auto', 'auto']} tickFormatter={chartTickFormatter(readings)} minTickGap={16} />
            <Tooltip labelFormatter={formatChartEvent} formatter={(value, name) => [TwoDecimalParse(value), unit]} />
            <Area
              dot={readings.length === 1}
              type='linear'
              dataKey='value'
              stroke={c.color}
              isAnimationActive={false}
              fill='none'
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    )
  }
}

const mapStateToProps = (state, ownProps) => {
  return {
    config: state.tcs.find((el) => { return el.id === ownProps.sensor_id }),
    usage: state.tc_usage[ownProps.sensor_id]
  }
}

const mapDispatchToProps = (dispatch) => {
  return {
    fetch: (id) => dispatch(fetchTCUsage(id))
  }
}

const ReadingsChart = connect(mapStateToProps, mapDispatchToProps)(RawReadingsChart)
export default ReadingsChart
