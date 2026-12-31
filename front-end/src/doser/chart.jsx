import React from 'react'
import { ResponsiveContainer, Tooltip, YAxis, XAxis, BarChart, Bar } from 'recharts'
import { fetchDoserUsage } from '../redux/actions/doser'
import { ParseTimestamp, timestampToEpoch, chartTickFormatter, formatChartEvent } from 'utils/timestamp'
import { connect } from 'react-redux'
import i18n from 'utils/i18n'
import ChartEmpty from 'ui_components/chart_empty'

export class RawDoserChart extends React.Component {
  constructor (props) {
    super(props)
    this.updateUsage = this.updateUsage.bind(this)
  }

  updateUsage () {
    this.props.fetchDoserUsage(this.props.doser_id)
  }

  componentDidMount () {
    if (this.props.config !== undefined) {
      this.updateUsage()
      const timer = window.setInterval(this.updateUsage, 10 * 1000)
      this.setState({ timer })
    }
  }

  componentDidUpdate (prevProps) {
    if (prevProps.config === undefined && this.props.config !== undefined) {
      this.updateUsage()
      const timer = window.setInterval(this.updateUsage, 10 * 1000)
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
      return <div />
    }
    if (this.props.config === undefined) {
      return <div />
    }
    const metrics = this.props.usage.historical.slice()
      .sort((a, b) => ParseTimestamp(a.time) - ParseTimestamp(b.time))
      .map(m => ({ ...m, ts: timestampToEpoch(m.time) }))
    const title = this.props.config.name + ' - ' + i18n.t('doser:doser_usage')
    if (metrics.length === 0) return <ChartEmpty title={title} />
    return (
      <>
        <span className='h6'>{title}</span>
        <ResponsiveContainer height={this.props.height} width='100%'>
          <BarChart data={metrics} barSize={8}>
            <Bar dataKey='pump' fill='#33b5e5' isAnimationActive={false} />
            <YAxis label={i18n.t('sec')} />
            <XAxis dataKey='ts' type='number' scale='time' domain={['auto', 'auto']} tickFormatter={chartTickFormatter(metrics)} minTickGap={16} />
            <Tooltip labelFormatter={formatChartEvent} />
          </BarChart>
        </ResponsiveContainer>
      </>
    )
  }
}

const mapStateToProps = (state, props) => {
  return {
    usage: state.doser_usage[props.doser_id],
    config: state.dosers.find(p => p.id === props.doser_id)
  }
}

const mapDispatchToProps = dispatch => {
  return {
    fetchDoserUsage: id => dispatch(fetchDoserUsage(id))
  }
}

const Chart = connect(
  mapStateToProps,
  mapDispatchToProps
)(RawDoserChart)
export default Chart
