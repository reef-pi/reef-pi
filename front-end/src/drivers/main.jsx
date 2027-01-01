import React from 'react'
import { fetchDrivers, fetchDriverOptions, deleteDriver, createDriver, updateDriver, provisionDriver } from 'redux/actions/drivers'
import { fetchOutlets } from 'redux/actions/outlets'
import { fetchInlets } from 'redux/actions/inlets'
import { fetchJacks } from 'redux/actions/jacks'
import { fetchAnalogInputs } from 'redux/actions/analog_inputs'
import { connect } from 'react-redux'
import Driver from './driver'
import New from './new'
import { validateDriver } from './api'
import { SortByName } from 'utils/sort_by_name'
import i18n from 'utils/i18n'
import { List } from '../../design-system/ui_kits/reef-pi-app/primitives/List'
import { driverTypeLabel } from './type_label'

const connectorDependencies = (props, driverId) => {
  const sources = [
    ['Outlet', props.outlets],
    ['Inlet', props.inlets],
    ['Jack', props.jacks],
    ['Analog input', props.analog_inputs]
  ]
  return sources.reduce((dependencies, [kind, connectors]) => {
    ;(connectors || []).forEach(connector => {
      if (connector.driver === driverId) dependencies.push({ kind, name: connector.name })
    })
    return dependencies
  }, [])
}

export class RawDriversMain extends React.Component {
  constructor (props) {
    super(props)
    this.list = this.list.bind(this)
    this.validate = this.validate.bind(this)
  }

  componentDidMount () {
    this.props.fetch()
    this.props.fetchDriverOptions()
    if (this.props.fetchOutlets) this.props.fetchOutlets()
    if (this.props.fetchInlets) this.props.fetchInlets()
    if (this.props.fetchJacks) this.props.fetchJacks()
    if (this.props.fetchAnalogInputs) this.props.fetchAnalogInputs()
  }

  validate (payload) {
    return validateDriver(payload)
  }

  list () {
    const items = []
    this.props.drivers.slice().sort((a, b) => SortByName(a, b))
      .forEach((d, n) => {
        items.push(
          <Driver
            key={d.id}
            driver={d}
            validate={this.validate}
            driverOptions={this.props.driverOptions}
            read_only={(d.type === 'rpi')}
            remove={this.props.delete}
            update={this.props.update}
            provision={this.props.provision}
            dependencies={connectorDependencies(this.props, d.id)}
          />
        )
      })
    return items
  }

  render () {
    const groups = this.props.drivers.slice().sort((a, b) => SortByName(a, b)).reduce((result, driver) => {
      const type = driver.type || i18n.t('configuration:drivers:unknown_type', { defaultValue: 'Other' })
      if (!result[type]) result[type] = []
      result[type].push(driver)
      return result
    }, {})
    return (
      <div className='reefpi-view reefpi-core-page reefpi-integrations-page'>
        <New
          drivers={this.props.drivers}
          hook={this.props.create}
          driverOptions={this.props.driverOptions}
          validate={this.validate}
        >
          <p className='reefpi-integrations-intro'>
            {i18n.t('configuration:drivers:intro', { defaultValue: 'Each driver supplies the pins for its connectors. Edit a driver to set its bus address and options.' })}
          </p>
        </New>
        {Object.keys(groups).sort((a, b) => driverTypeLabel(a).localeCompare(driverTypeLabel(b))).map(type => (
          <section className='reefpi-integration-section' key={type}>
            <div className='reefpi-integration-section__header'>
              <h2>{driverTypeLabel(type)}</h2>
            </div>
            <List density='compact'>
              {groups[type].map(driver => (
                <Driver
                  key={driver.id}
                  driver={driver}
                  validate={this.validate}
                  driverOptions={this.props.driverOptions}
                  read_only={driver.type === 'rpi'}
                  remove={this.props.delete}
                  update={this.props.update}
                  provision={this.props.provision}
                  dependencies={connectorDependencies(this.props, driver.id)}
                />
              ))}
            </List>
          </section>
        ))}
        {this.props.drivers.length === 0 && (
          <List empty={i18n.t('configuration:drivers:empty', { defaultValue: 'No drivers configured.' })} />
        )}
      </div>
    )
  }
}

export const mapStateToProps = state => {
  return {
    drivers: state.drivers,
    driverOptions: state.driverOptions,
    outlets: state.outlets,
    inlets: state.inlets,
    jacks: state.jacks,
    analog_inputs: state.analog_inputs
  }
}

export const mapDispatchToProps = dispatch => {
  return {
    fetch: () => dispatch(fetchDrivers()),
    fetchDriverOptions: () => dispatch(fetchDriverOptions()),
    fetchOutlets: () => dispatch(fetchOutlets()),
    fetchInlets: () => dispatch(fetchInlets()),
    fetchJacks: () => dispatch(fetchJacks()),
    fetchAnalogInputs: () => dispatch(fetchAnalogInputs()),
    create: d => dispatch(createDriver(d)),
    delete: id => dispatch(deleteDriver(id)),
    update: (id, p) => dispatch(updateDriver(id, p)),
    provision: id => dispatch(provisionDriver(id))
  }
}

const Drivers = connect(
  mapStateToProps,
  mapDispatchToProps
)(RawDriversMain)
export default Drivers
