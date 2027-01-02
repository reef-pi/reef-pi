import React from 'react'
import { Tooltip, ResponsiveContainer, ComposedChart, Line, YAxis, XAxis, Bar, ReferenceLine } from 'recharts'
import { timestampToEpoch, chartTickFormatter, formatChartEvent } from 'utils/timestamp'
import { fetchTCUsage } from '../redux/actions/tcs'
import { connect } from 'react-redux'
import { TwoDecimalParse } from 'utils/two_decimal_parse'
import { PercentOf } from 'utils/percent_of'
import i18next from 'i18next'
import ChartEmpty from 'ui_components/chart_empty'
import { chartDomain } from 'utils/chart_domain'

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
      return <ChartEmpty title={this.props.config.name}>No temperature history yet</ChartEmpty>
    }
    const usage = this.props.usage.historical
      .map(v => ({ ...v, cooler: v.cooler * -1 }))
      .sort((a, b) => timestampToEpoch(a.time) - timestampToEpoch(b.time))
      .map(m => ({ ...m, ts: timestampToEpoch(m.time) }))

    const formatTick = chartTickFormatter(usage)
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
              domain={chartDomain(c)}
              allowDecimals='false'
            />
            <YAxis yAxisId='right' orientation='right' />
            <ReferenceLine yAxisId='right' y={0} />
            <XAxis dataKey='ts' type='number' scale='time' domain={['auto', 'auto']} tickFormatter={formatTick} minTickGap={16} />
            <Tooltip labelFormatter={formatChartEvent} formatter={(value, name) => formatLegend(value, name, unit)} />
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
