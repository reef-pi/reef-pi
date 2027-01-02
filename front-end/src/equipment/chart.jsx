import React from 'react'
import { fetchEquipment } from '../redux/actions/equipment'
import { connect } from 'react-redux'
import i18next from 'i18next'
import { watchEquipment } from './polling'

// The "Equipment (Bar Chart)" dashboard cell. It drew one full-height bar
// per equipment, green when on and red when off, so the bar carried no value
// and state was told only by colour (#3616). It now lists each equipment
// with an "On" / "Off" chip: the word is always there, and the chip is
// filled brand green when on and outlined when off. The cell type and its
// saved config are unchanged.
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
    const title = i18next.t('capabilities:equipment')
    return (
      <div className='reefpi-view'>
        <span className='h6'>{title}</span>
        <ul className='reefpi-equipment-states' aria-label={title}>
          {this.props.equipment.map(eq => (
            <li key={eq.id} className='reefpi-equipment-states__item'>
              <span className='reefpi-equipment-states__name'>{eq.name}</span>
              <span className={'reefpi-equipment-states__chip reefpi-equipment-states__chip--' + (eq.on ? 'on' : 'off')}>
                {eq.on ? i18next.t('on', { defaultValue: 'On' }) : i18next.t('off', { defaultValue: 'Off' })}
              </span>
            </li>
          ))}
        </ul>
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
