import React from 'react'
import { ResponsiveContainer, Tooltip, XAxis, YAxis, LineChart, Line } from 'recharts'
import { fetchLightUsage } from 'redux/actions/lights'
import { connect } from 'react-redux'
import i18next from 'i18next'
import { TwoDecimalParse } from 'utils/two_decimal_parse'
import { timestampToEpoch, chartTickFormatter, formatChartEvent } from 'utils/timestamp'
import ChartEmpty from 'ui_components/chart_empty'

export class RawGenericLightChart extends React.Component {
  componentDidMount () {
    if (this.props.light !== undefined) {
      this.props.fetch(this.props.light_id)
      const timer = window.setInterval(() => { this.props.fetch(this.props.light_id) }, 10 * 1000)
      this.setState({ timer })
    }
  }

  componentDidUpdate (prevProps) {
    if (prevProps.light === undefined && this.props.light !== undefined) {
      this.props.fetch(this.props.light_id)
      const timer = window.setInterval(() => { this.props.fetch(this.props.light_id) }, 10 * 1000)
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
      return (<span>{i18next.t('loading')}</span>)
    }
    const l = this.props.light
    if (l === undefined) {
      return (<span>{i18next.t('loading')}</span>)
    }

    const samples = (this.props.usage.current || [])
      .filter(row => typeof row?.time === 'string' && row.channels)
      .map(row => ({ row, ts: timestampToEpoch(row.time) }))
      .filter(sample => Number.isFinite(sample.ts))
      .sort((a, b) => a.ts - b.ts)
    const cutoff = samples[samples.length - 1]?.ts - 86400000
    // The controller records light usage twice a minute, but its timestamps
    // only have minutes, so most arrive in pairs with the same time. With
    // repeated times Recharts drew one tick per sample, which on a phone
    // piled up into a grey bar under the chart (#3611). Keep the last sample
    // of each time.
    const usage = samples
      .filter(sample => sample.ts > cutoff)
      .filter((sample, i, all) => all[i + 1]?.ts !== sample.ts)
      .map(({ row, ts }) => ({ ...row, ...row.channels, ts }))

    if (usage.length === 0) return <ChartEmpty title={l.name} />

    const lines = []
    Object.entries(l.channels).forEach(([k, ch]) => {
      lines.push(
        <Line
          type='monotone'
          dataKey={ch.name}
          stroke={ch.color}
          key={ch.name}
          isAnimationActive={false}
          dot={usage.length === 1}
        />)
    })

    return (
      <div className='reefpi-view'>
        <span className='h6'>{l.name}</span>
        <ResponsiveContainer height={this.props.height} width='100%'>
          <LineChart data={usage}>
            {/* Channels are percentages: a fixed 0–100 axis, not one fitted to a flat 0 (#3593). */}
            <YAxis domain={[0, 100]} unit='%' />
            <XAxis dataKey='ts' type='number' scale='time' domain={['auto', 'auto']} tickFormatter={chartTickFormatter(usage)} minTickGap={16} />
            <Tooltip labelFormatter={formatChartEvent} formatter={(value, name) => [TwoDecimalParse(value)]} />
            {lines}
          </LineChart>
        </ResponsiveContainer>
      </div>
    )
  }
}

const mapStateToProps = (state, ownProps) => {
  return {
    light: state.lights.find((el) => { return el.id === ownProps.light_id }),
    usage: state.light_usage[ownProps.light_id]
  }
}

const mapDispatchToProps = (dispatch) => {
  return {
    fetch: (id) => dispatch(fetchLightUsage(id))
  }
}

const GenericLightChart = connect(mapStateToProps, mapDispatchToProps)(RawGenericLightChart)
export default GenericLightChart
