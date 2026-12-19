import React from 'react'
import { ResponsiveContainer, Tooltip, XAxis, BarChart, Bar } from 'recharts'
import { fetchEquipment } from '../redux/actions/equipment'
import { connect } from 'react-redux'
import i18next from 'i18next'
import { watchEquipment } from './polling'

const chartContainerStyle = {
  display: 'grid',
  gap: 'var(--reefpi-space-xs)',
  minWidth: 0,
  width: '100%'
}

const titleStyle = {
  color: 'var(--reefpi-color-text)',
  fontFamily: 'var(--reefpi-font-app)',
  fontSize: '1rem',
  fontWeight: 600,
  lineHeight: 1.35
}

class CustomToolTip extends React.Component {
  render () {
    if (this.props.payload === undefined) {
      return <span />
    }
    const el = this.props.payload[0]
    if (el === undefined) {
      return <span />
    }
    if (el.dataKey === 'onstate') {
      return (<span>{i18next.t('on')}</span>)
    }
    return (<span>{i18next.t('off')}</span>)
  }
}

export class RawEquipmentChart extends React.Component {
  componentDidMount () {
    this.props.fetchEquipment()
    this.stopPolling = watchEquipment(this.props.dispatch)
  }

  componentWillUnmount () {
    this.stopPolling()
  }

  render () {
    if (this.props.equipment === undefined) {
      return <div />
    }
    const equipment = this.props.equipment.map(eq => ({
      ...eq,
      onstate: eq.on ? 1 : undefined,
      offstate: eq.on ? undefined : 1
    }))
    return (
      <div style={chartContainerStyle}>
        <span style={titleStyle}>{i18next.t('capabilities:equipment')}</span>
        <ResponsiveContainer height={this.props.height} width='100%'>
          <BarChart data={equipment}>
            <Bar dataKey='onstate' fill='#00c851' isAnimationActive={false} stackId='a' />
            <Bar dataKey='offstate' fill='#ff4444' isAnimationActive={false} stackId='a' />
            <XAxis dataKey='name' />
            <Tooltip content={<CustomToolTip />} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    )
  }
}

const mapStateToProps = state => {
  return {
    equipment: state.equipment
  }
}

const mapDispatchToProps = dispatch => {
  return {
    dispatch,
    fetchEquipment: () => dispatch(fetchEquipment())
  }
}

const EquipmentChart = connect(
  mapStateToProps,
  mapDispatchToProps
)(RawEquipmentChart)
export default EquipmentChart
