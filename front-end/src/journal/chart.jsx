import React from 'react'
import { ParseTimestamp, chartTickFormatter, formatChartEvent } from 'utils/timestamp'
import { ResponsiveContainer, Tooltip, YAxis, XAxis, LineChart, Line } from 'recharts'
import { fetchJournalUsage } from 'redux/actions/journal'
import { connect } from 'react-redux'
import ChartEmpty from 'ui_components/chart_empty'

export class RawJournalChart extends React.Component {
  componentDidMount () {
    if (this.props.config !== undefined) {
      this.props.fetch(this.props.journal_id)
      const timer = window.setInterval(() => {
        this.props.fetch(this.props.journal_id)
      }, 10 * 1000)
      this.setState({ timer })
    }
  }

  componentDidUpdate (prevProps) {
    if (prevProps.config === undefined && this.props.config !== undefined) {
      this.props.fetch(this.props.journal_id)
      const timer = window.setInterval(() => {
        this.props.fetch(this.props.journal_id)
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
    if (this.props.readings === undefined) {
      return (<div />)
    }
    const metrics = this.props.readings.historical
      .map(m => ({ ...m, ts: ParseTimestamp(m.timestamp).getTime() }))
      .sort((a, b) => a.ts - b.ts)
    if (metrics.length === 0) return <ChartEmpty title={this.props.config.name} />
    const current = metrics[metrics.length - 1].value
    return (
      <div className='reefpi-view'>
        <span className='h6'>{this.props.config.name}({current})</span>
        <ResponsiveContainer height={this.props.height}>
          <LineChart data={metrics}>
            <Line dataKey='value' isAnimationActive={false} dot={false} />
            <XAxis dataKey='ts' type='number' scale='time' domain={['auto', 'auto']} tickFormatter={chartTickFormatter(metrics)} minTickGap={16} />
            <Tooltip labelFormatter={formatChartEvent} formatter={(value, name) => [value, this.props.config.unit]} />
            <YAxis dataKey='value' />
          </LineChart>
        </ResponsiveContainer>
      </div>
    )
  }
}

const mapStateToProps = (state, ownProps) => {
  return {
    config: state.journals.find((j) => j.id === ownProps.journal_id),
    readings: state.journal_usage[ownProps.journal_id]
  }
}

const mapDispatchToProps = (dispatch) => {
  return {
    fetch: (id) => dispatch(fetchJournalUsage(id))
  }
}

const Chart = connect(mapStateToProps, mapDispatchToProps)(RawJournalChart)
export default Chart
