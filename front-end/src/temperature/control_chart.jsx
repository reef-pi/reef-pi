import React from 'react'
import { Tooltip, ResponsiveContainer, ComposedChart, Line, YAxis, XAxis, Bar, ReferenceLine } from 'recharts'
import { timestampToEpoch, formatChartTime } from 'utils/timestamp'
import { fetchTCUsage } from '../redux/actions/tcs'
import { connect } from 'react-redux'
import { TwoDecimalParse } from 'utils/two_decimal_parse'
import { PercentOf } from 'utils/percent_of'
import i18next from 'i18next'

export class RawControlChart extends React.Component {
  componentDidMount () {
    if (this.props.config !== undefined) {
      this.props.fetchTCUsage(this.props.sensor_id)
      const timer = window.setInterval(() => {
        this.props.fetchTCUsage(this.props.sensor_id)
      }, 10 * 1000)
      this.setState({ timer })
    }
  }

  componentDidUpdate (prevProps) {
    if (prevProps.config === undefined && this.props.config !== undefined) {
      this.props.fetchTCUsage(this.props.sensor_id)
      const timer = window.setInterval(() => {
        this.props.fetchTCUsage(this.props.sensor_id)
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
      return <div />
    }
    if (this.props.usage === undefined) {
      return <div />
    }
    if (!this.props.usage.historical?.length) {
      return <div className='reefpi-view'>{this.props.config.name} — No temperature history yet</div>
    }
    const usage = this.props.usage.historical
      .map(v => ({ ...v, cooler: v.cooler * -1 }))
      .sort((a, b) => timestampToEpoch(a.time) - timestampToEpoch(b.time))
      .map(m => ({ ...m, ts: timestampToEpoch(m.time) }))

    const first = new Date(usage[0]?.ts)
    const last = new Date(usage[usage.length - 1]?.ts)
    const multipleDays = usage.length > 1 && first.toDateString() !== last.toDateString()
    const tickDate = new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
      year: first.getFullYear() === last.getFullYear() ? undefined : 'numeric'
    })
    const formatTick = ts => multipleDays ? tickDate.format(ts) + ' ' + formatChartTime(ts) : formatChartTime(ts)
    const c = this.props.config.chart
    const unit = this.props.config.fahrenheit ? '°F' : '°C'
    return (
      <div className='reefpi-view'>
        <span className='h6'>
          {this.props.config.name}
        </span>
        <ResponsiveContainer height={this.props.height} width='100%'>
          <ComposedChart data={usage}>
            <YAxis
              dataKey='value'
              type='number'
              yAxisId='left'
              orientation='left'
              domain={[c.ymin, c.ymax]}
              allowDecimals='false'
            />
            <YAxis yAxisId='right' orientation='right' />
            <ReferenceLine yAxisId='right' y={0} />
            <XAxis dataKey='ts' type='number' scale='time' domain={['auto', 'auto']} tickFormatter={formatTick} minTickGap={16} />
            <Tooltip labelFormatter={ts => new Date(Number(ts)).toLocaleString()} formatter={(value, name) => formatLegend(value, name, unit)} />
            <Bar dataKey='up' fill='#ffbb33' isAnimationActive={false} yAxisId='right' stackId='t' />
            <Bar dataKey='down' fill='#33b5e5' isAnimationActive={false} yAxisId='right' stackId='t' />
            <Line
              type='monotone'
              stroke={this.props.config.chart.color}
              isAnimationActive={false}
              yAxisId='left'
              dot={false}
              dataKey='value'
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    )
  }
}

const formatLegend = (value, name, unit) => {
  if (name === 'value') {
    return [TwoDecimalParse(value), unit]
  } else {
    return [PercentOf(value, 3600) + '%', i18next.t('temperature:chart:' + name)]
  }
}
const mapStateToProps = (state, ownProps) => {
  return {
    config: state.tcs.find(el => {
      return el.id === ownProps.sensor_id
    }),
    usage: state.tc_usage[ownProps.sensor_id]
  }
}

const mapDispatchToProps = dispatch => {
  return {
    fetchTCUsage: id => dispatch(fetchTCUsage(id))
  }
}

const ControlChart = connect(
  mapStateToProps,
  mapDispatchToProps
)(RawControlChart)
export default ControlChart
