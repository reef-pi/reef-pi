import React from 'react'
import { Tooltip, Area, YAxis, XAxis, AreaChart, ResponsiveContainer } from 'recharts'
import { fetchTCUsage } from '../redux/actions/tcs'
import { connect } from 'react-redux'
import { TwoDecimalParse } from 'utils/two_decimal_parse'
import { timestampToEpoch } from 'utils/timestamp'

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
      return <div className='reefpi-view'>{this.props.config.name} — No temperature readings yet</div>
    }
    // Keep the last recorded day visible when the probe is offline or midnight passes.
    const readings = samples.filter(r => r.ts > latest.ts - 86400000)
    const stale = Date.now() - latest.ts > (2 * (this.props.config.period || 60) + 60) * 1000
    const value = TwoDecimalParse(latest.value) + ' ' + unit
    const label = stale ? 'Last recorded ' + value + ' · ' + new Date(latest.ts).toLocaleString() : value

    return (
      <div className='reefpi-view'>
        <span className='h6'>{this.props.config.name} — {label}</span>
        <ResponsiveContainer height={this.props.height} width='100%'>
          <AreaChart data={readings}>
            <defs>
              <linearGradient id='gradient' x1='0' y1='0' x2='0' y2='1'>
                <stop offset='5%' stopColor={c.color} stopOpacity={0.8} />
                <stop offset='95%' stopColor={c.color} stopOpacity={0} />
              </linearGradient>
            </defs>
            <YAxis dataKey='value' allowDecimals='false' domain={[c.ymin, c.ymax]} />
            <XAxis dataKey='time' />
            <Tooltip formatter={(value, name) => [TwoDecimalParse(value), unit]} />
            <Area
              dot={readings.length === 1}
              type='linear'
              dataKey='value'
              stroke={c.color}
              isAnimationActive={false}
              fillOpacity={1}
              fill='url(#gradient)'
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
