import React from 'react'
import { ParseTimestamp, chartTickFormatter, formatChartEvent } from 'utils/timestamp'
import { Tooltip, ResponsiveContainer, ComposedChart, Line, YAxis, XAxis, Bar, ReferenceLine } from 'recharts'
import { fetchProbeReadings } from 'redux/actions/phprobes'
import { connect } from 'react-redux'
import { TwoDecimalParse } from 'utils/two_decimal_parse'
import humanizeDuration from 'humanize-duration'
import ChartEmpty from 'ui_components/chart_empty'
import { chartDomain } from 'utils/chart_domain'

export class RawControlChart extends React.Component {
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
      return <div />
    }
    if (this.props.readings === undefined) {
      return <div />
    }
    const metrics = this.props.readings.historical
      .map(m => ({ ...m, ts: ParseTimestamp(m.time).getTime() }))
      .sort((a, b) => a.ts - b.ts)
    if (metrics.length === 0) return <ChartEmpty title={this.props.config.name} />
    let current = metrics[metrics.length - 1].value
    if (current !== '') {
      current = TwoDecimalParse(current)
    }
    const c = this.props.config.chart
    return (
      <div className='reefpi-view'>
        <span className='h6'>{this.props.config.name}({current})</span>
        <ResponsiveContainer height={this.props.height} width='100%'>
          <ComposedChart data={metrics}>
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
            <XAxis dataKey='ts' type='number' scale='time' domain={['auto', 'auto']} tickFormatter={chartTickFormatter(metrics)} minTickGap={16} />
            <Tooltip
              labelFormatter={formatChartEvent}
              formatter={(value, name) => {
                switch (name) {
                  case 'value':
                    return [TwoDecimalParse(value), c.unit]
                  case 'up':
                    return humanizeDuration(value * 1000)
                  case 'down':
                    return humanizeDuration(value * 1000)
                }
              }}
            />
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

export const mapStateToProps = (state, ownProps) => {
  return {
    config: state.phprobes.find((p) => p.id === ownProps.probe_id),
    readings: state.ph_readings[ownProps.probe_id]
  }
}

export const mapDispatchToProps = dispatch => {
  return {
    fetchProbeReadings: (id) => dispatch(fetchProbeReadings(id))
  }
}

const ControlChart = connect(
  mapStateToProps,
  mapDispatchToProps
)(RawControlChart)
export default ControlChart
