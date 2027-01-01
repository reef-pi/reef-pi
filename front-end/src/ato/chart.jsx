import React from 'react'
import { ParseTimestamp, timestampToEpoch, chartTickFormatter, formatChartEvent } from 'utils/timestamp'
import { ResponsiveContainer, Tooltip, YAxis, XAxis, BarChart, Bar, Label } from 'recharts'
import { fetchATOUsage } from '../redux/actions/ato'
import { connect } from 'react-redux'
import i18next from 'i18next'

export class RawATOChart extends React.Component {
  constructor (props) {
    super(props)
    this.updateUsage = this.updateUsage.bind(this)
  }

  updateUsage () {
    this.props.fetchATOUsage(this.props.ato_id)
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
      .sort((a, b) => ParseTimestamp(a.time).getTime() - ParseTimestamp(b.time).getTime())
      .map(m => ({ ...m, ts: timestampToEpoch(m.time) }))
    // No usage: the title and a line saying so, not an empty chart's height
    // of blank space (#3592).
    if (metrics.length === 0) {
      return (
        <>
          <span className='h6'>{this.props.config.name}</span>
          <p className='reefpi-dashboard-cell__empty'>{i18next.t('ato:empty_usage', { defaultValue: 'No top-off usage yet. Usage appears after reef-pi commands the configured target.' })}</p>
        </>
      )
    }
    return (
      <>
        <span className='h6'>{this.props.config.name}</span>
        <ResponsiveContainer height={this.props.height} width='100%'>
          <BarChart data={metrics} barSize={8}>
            <Bar dataKey='pump' unit=' s' fill='#33b5e5' isAnimationActive={false} />
            <YAxis type='number'>
              <Label
                value={i18next.t('sec')}
                position='insideLeft'
                angle={-90}
                style={{ textAnchor: 'middle' }}
              />
            </YAxis>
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
    usage: state.ato_usage[props.ato_id],
    config: state.atos.find(p => p.id === props.ato_id)
  }
}

const mapDispatchToProps = dispatch => {
  return {
    fetchATOUsage: id => dispatch(fetchATOUsage(id))
  }
}

const Chart = connect(
  mapStateToProps,
  mapDispatchToProps
)(RawATOChart)
export default Chart
