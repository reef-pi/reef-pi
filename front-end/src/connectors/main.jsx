import React from 'react'
import ConnectorForm, { kindsForDriver } from './connector_form'
import i18n from 'utils/i18n'
import { FaChevronDown, FaChevronUp, FaEllipsisVertical } from 'react-icons/fa6'
import { confirm } from 'utils/confirm'
import { showError } from 'utils/alert'
import { connect } from 'react-redux'
import { fetchDrivers } from 'redux/actions/drivers'
import { fetchOutlets, deleteOutlet, updateOutlet, createOutlet } from 'redux/actions/outlets'
import { fetchInlets, deleteInlet, updateInlet, createInlet } from 'redux/actions/inlets'
import { fetchJacks, deleteJack, updateJack, createJack } from 'redux/actions/jacks'
import { fetchAnalogInputs, deleteAnalogInput, updateAnalogInput, createAnalogInput } from 'redux/actions/analog_inputs'
import Button from '../../design-system/ui_kits/reef-pi-app/primitives/Button'
import { Input, Select } from '../../design-system/ui_kits/reef-pi-app/primitives/Form'
import { Menu } from '../../design-system/ui_kits/reef-pi-app/primitives/Interaction'
import { List, ListItem } from '../../design-system/ui_kits/reef-pi-app/primitives/List'

const CONNECTOR_KINDS = {
  inlet: { label: 'Inlet', deleteProp: 'deleteInlet', updateProp: 'updateInlet', createProp: 'createInlet' },
  outlet: { label: 'Outlet', deleteProp: 'deleteOutlet', updateProp: 'updateOutlet', createProp: 'createOutlet' },
  analog: { label: 'Analog input', deleteProp: 'deleteAnalogInput', updateProp: 'updateAnalogInput', createProp: 'createAnalogInput' },
  jack: { label: 'Jack', deleteProp: 'deleteJack', updateProp: 'updateJack', createProp: 'createJack' }
}

const getLocalStorage = () => {
  if (typeof window === 'undefined' || !window.localStorage) return undefined
  return window.localStorage
}

const readGroupOpenState = driverName => {
  const storage = getLocalStorage()
  if (!storage) return true
  const value = storage.getItem('reefpi.connectors.' + driverName + '.open')
  return value === null ? true : value === 'true'
}

const driverDisplayName = (driverMap, driverId) => {
  return (driverMap[driverId] || {}).name || driverId || 'Unassigned'
}

// Entries in the driver's pinmap, one per kind and pin: the cells of the channel grid.
const pinmapEntryCount = driver => {
  if (!driver || !driver.pinmap) return 0
  return Object.keys(driver.pinmap).reduce((total, kind) => total + (driver.pinmap[kind] || []).length, 0)
}

// A driver lists a pin once per capability (a PCA9685 or Tasmota channel is both a digital
// output and a PWM channel), but it is one pin. Pins are told apart by number alone, as
// conflicts are: two connectors on the same pin of a driver clash whatever their kind.
const driverPins = driver => {
  const pins = new Set()
  if (!driver || !driver.pinmap) return pins
  Object.keys(driver.pinmap).forEach(kind => (driver.pinmap[kind] || []).forEach(pin => pins.add(pin)))
  return pins
}

export const groupCounts = group => {
  const assigned = new Set()
  group.channels.forEach(channel => (channel.pins || []).forEach(pin => assigned.add(pin)))
  const total = new Set([...driverPins(group.driver), ...assigned]).size
  const inUse = group.channels.filter(channel => (channel.used_by || []).length > 0).length
  return { assigned: assigned.size, total, inUse, connectors: group.channels.length }
}

const pinmapKindToConnectorKind = kind => {
  if (kind === 'digital-output') return 'outlet'
  if (kind === 'digital-input') return 'inlet'
  if (kind === 'analog-input') return 'analog'
  if (kind === 'pwm') return 'jack'
  return kind
}

const gridChannelsForGroup = group => {
  if (!group.driver || !group.driver.pinmap) return group.channels
  const byKindAndPin = {}
  const driverName = group.driver.name || group.driver.id
  const autoProvisionedName = pin => driverName + '-' + pin
  const channelScore = (channel, pin) => {
    const explicitName = channel.name !== autoProvisionedName(pin)
    const singlePin = (channel.pins || []).length === 1
    return (explicitName ? 4 : 0) + (singlePin ? 2 : 0)
  }
  group.channels.forEach(channel => {
    channel.pins.forEach(pin => {
      const key = channel.kind + ':' + pin
      if (!byKindAndPin[key] || channelScore(channel, pin) > channelScore(byKindAndPin[key], pin)) {
        byKindAndPin[key] = channel
      }
    })
  })
  const displayChannels = []
  Object.keys(group.driver.pinmap).sort().forEach(pinmapKind => {
    const kind = pinmapKindToConnectorKind(pinmapKind)
    ;(group.driver.pinmap[pinmapKind] || []).forEach(pin => {
      displayChannels.push(byKindAndPin[kind + ':' + pin] || {
        id: group.driver.id + ':' + kind + ':' + pin,
        name: 'Available',
        kind,
        driver: group.driver.id,
        pins: [pin],
        placeholder: true
      })
    })
  })
  return displayChannels
}

const buildChannels = props => {
  const channels = []
  ;(props.inlets || []).forEach(conn => channels.push({ ...conn, kind: 'inlet', pins: [conn.pin] }))
  ;(props.outlets || []).forEach(conn => channels.push({ ...conn, kind: 'outlet', pins: [conn.pin] }))
  ;(props.analog_inputs || []).forEach(conn => channels.push({ ...conn, kind: 'analog', pins: [conn.pin] }))
  ;(props.jacks || []).forEach(conn => channels.push({ ...conn, kind: 'jack', pins: conn.pins || [] }))
  return channels
}

const markConflicts = channels => {
  const pinMap = {}
  channels.forEach(channel => {
    channel.pins.forEach(pin => {
      const key = channel.driver + ':' + pin
      if (!pinMap[key]) pinMap[key] = []
      pinMap[key].push(channel.id)
    })
  })
  return channels.map(channel => {
    const conflict = channel.pins.some(pin => (pinMap[channel.driver + ':' + pin] || []).length > 1)
    return { ...channel, conflict }
  })
}

const selectedKey = channel => channel.kind + ':' + channel.id

// Names of the equipment, ATO, lights, dosers, macros, pH probes or temperature
// controllers using the connector, as reported by the API.
export const usedBy = channel => channel.used_by || []

// The API leaves used_by out when it cannot tell what uses the connector.
export const usageUnknown = channel => !channel.placeholder && !Array.isArray(channel.used_by)

// A connector in use cannot be deleted: the controller refuses it, so say why before asking.
const inUseMessage = channels => channels
  .filter(channel => usedBy(channel).length > 0)
  .map(channel => channel.name + ' is used by ' + usedBy(channel).join(', '))
  .join('. ')

const channelDisplayName = channel => {
  if (!channel.placeholder) return channel.name
  const pin = (channel.pins || [])[0]
  if (channel.kind === 'jack') return 'J' + pin
  return String(pin)
}

const batchMovePayload = (channel, driver) => {
  const payload = {
    name: channel.name,
    driver
  }
  if (channel.reverse !== undefined) payload.reverse = channel.reverse
  if (channel.kind === 'jack') payload.pins = channel.pins || []
  else payload.pin = channel.pin
  if (channel.equipment) payload.equipment = channel.equipment
  return payload
}

class connectors extends React.Component {
  constructor (props) {
    super(props)
    const openGroups = {}
    ;(props.drivers || []).forEach(driver => {
      openGroups[driver.name || driver.id] = readGroupOpenState(driver.name || driver.id)
    })
    this.state = {
      filter: '',
      inUseOnly: false,
      conflictsOnly: false,
      selected: {},
      batchDriver: '',
      form: null,
      openGroups
    }
    this.handleFilterChange = this.handleFilterChange.bind(this)
    this.handleInUseOnlyToggle = this.handleInUseOnlyToggle.bind(this)
    this.handleConflictsOnlyToggle = this.handleConflictsOnlyToggle.bind(this)
    this.toggleGroup = this.toggleGroup.bind(this)
    this.toggleSelection = this.toggleSelection.bind(this)
    this.handleBatchDelete = this.handleBatchDelete.bind(this)
    this.handleBatchDriverChange = this.handleBatchDriverChange.bind(this)
    this.handleBatchMove = this.handleBatchMove.bind(this)
    this.handleClearSelection = this.handleClearSelection.bind(this)
    this.openCreate = this.openCreate.bind(this)
    this.handleOpenEdit = this.handleOpenEdit.bind(this)
    this.handleEditChannel = this.handleEditChannel.bind(this)
    this.handleDeleteChannel = this.handleDeleteChannel.bind(this)
    this.handleCloseForm = this.handleCloseForm.bind(this)
    this.handleFormSubmit = this.handleFormSubmit.bind(this)
    this.handleChannelClick = this.handleChannelClick.bind(this)
  }

  componentDidMount () {
    if (this.props.fetchDrivers) this.props.fetchDrivers()
    if (this.props.fetchOutlets) this.props.fetchOutlets()
    if (this.props.fetchInlets) this.props.fetchInlets()
    if (this.props.fetchJacks) this.props.fetchJacks()
    if (this.props.fetchAnalogInputs) this.props.fetchAnalogInputs()
  }

  componentDidUpdate (prevProps) {
    if (prevProps.drivers === this.props.drivers) return
    const nextOpenGroups = { ...this.state.openGroups }
    ;(this.props.drivers || []).forEach(driver => {
      const driverName = driver.name || driver.id
      if (nextOpenGroups[driverName] === undefined) nextOpenGroups[driverName] = readGroupOpenState(driverName)
    })
    this.setState({ openGroups: nextOpenGroups })
  }

  handleFilterChange (e) {
    this.setState({ filter: e.target.value })
  }

  handleInUseOnlyToggle () {
    this.setState({ inUseOnly: !this.state.inUseOnly })
  }

  handleConflictsOnlyToggle () {
    this.setState({ conflictsOnly: !this.state.conflictsOnly })
  }

  handleBatchDriverChange (e) {
    this.setState({ batchDriver: e.target.value })
  }

  toggleGroup (driverName) {
    const open = !this.state.openGroups[driverName]
    const storage = getLocalStorage()
    if (storage) storage.setItem('reefpi.connectors.' + driverName + '.open', String(open))
    this.setState({
      openGroups: {
        ...this.state.openGroups,
        [driverName]: open
      }
    })
  }

  toggleSelection (channel) {
    const key = selectedKey(channel)
    const selected = { ...this.state.selected }
    if (selected[key]) delete selected[key]
    else selected[key] = channel
    this.setState({ selected })
  }

  selectedChannels () {
    return Object.keys(this.state.selected).map(key => this.state.selected[key])
  }

  handleBatchDelete () {
    const selected = this.selectedChannels()
    if (selected.length === 0) return
    const inUse = inUseMessage(selected)
    if (inUse) {
      showError(inUse + '. Remove it there first.')
      return
    }
    const names = selected.map(channel => channel.name).join(', ')
    const message = <div><p>Delete {selected.length} connectors: {names}</p></div>
    confirm('Delete selected connectors?', { description: message, destructive: true }).then(() => {
      selected.forEach(channel => {
        const deleteProp = CONNECTOR_KINDS[channel.kind].deleteProp
        this.props[deleteProp](channel.id)
      })
      this.setState({ selected: {} })
    })
  }

  handleClearSelection () {
    this.setState({ selected: {}, batchDriver: '' })
  }

  handleBatchMove () {
    const selected = this.selectedChannels()
    if (selected.length === 0 || !this.state.batchDriver) return
    selected.forEach(channel => {
      const updateProp = CONNECTOR_KINDS[channel.kind].updateProp
      this.props[updateProp](channel.id, batchMovePayload(channel, this.state.batchDriver))
    })
    this.setState({ selected: {} })
  }

  openCreate (driver) {
    const kind = (driver ? kindsForDriver(driver) : [])[0] || 'outlet'
    this.setState({
      form: { mode: 'create', kind, key: 'create-' + Date.now(), initial: driver ? { driver: driver.id } : {} }
    })
  }

  handleOpenEdit () {
    const selected = this.selectedChannels()
    if (selected.length !== 1) return
    const channel = selected[0]
    this.setState({
      form: {
        mode: 'edit',
        kind: channel.kind,
        key: selectedKey(channel),
        channel,
        initial: {
          name: channel.name,
          driver: channel.driver,
          pin: channel.pin,
          pins: channel.pins,
          reverse: channel.reverse,
          equipment: channel.equipment
        }
      }
    })
  }

  handleEditChannel (channel) {
    this.setState({
      selected: { [selectedKey(channel)]: channel },
      form: {
        mode: 'edit',
        kind: channel.kind,
        key: selectedKey(channel),
        channel,
        initial: {
          name: channel.name,
          driver: channel.driver,
          pin: channel.pin,
          pins: channel.pins,
          reverse: channel.reverse,
          equipment: channel.equipment
        }
      }
    })
  }

  handleDeleteChannel (channel) {
    const inUse = inUseMessage([channel])
    if (inUse) {
      showError(inUse + '. Remove it there first.')
      return
    }
    const message = <div><p>Delete connector {channel.name}?</p></div>
    confirm('Delete connector?', { description: message, destructive: true }).then(() => {
      const deleteProp = CONNECTOR_KINDS[channel.kind].deleteProp
      this.props[deleteProp](channel.id)
      const selected = { ...this.state.selected }
      delete selected[selectedKey(channel)]
      this.setState({ selected })
    })
  }

  handleCloseForm () {
    this.setState({ form: null })
  }

  handleFormSubmit (kind, payload) {
    const form = this.state.form
    if (form.mode === 'edit') {
      this.props[CONNECTOR_KINDS[kind].updateProp](form.channel.id, payload)
    } else {
      this.props[CONNECTOR_KINDS[kind].createProp](payload)
    }
    this.setState({ form: null, selected: {} })
  }

  handleChannelClick (channel) {
    if (channel.placeholder) {
      this.setState({
        form: {
          mode: 'create',
          kind: channel.kind,
          key: 'create-' + channel.id,
          initial: { driver: channel.driver, pin: channel.pins[0] }
        }
      })
      return
    }
    this.toggleSelection(channel)
  }

  groups () {
    const driverMap = {}
    ;(this.props.drivers || []).forEach(driver => { driverMap[driver.id] = driver })
    const filter = this.state.filter.trim().toLowerCase()
    const channels = markConflicts(buildChannels(this.props))
      .filter(channel => {
        const haystack = [
          channel.name,
          channel.driver,
          driverDisplayName(driverMap, channel.driver),
          String(channel.pin),
          (channel.pins || []).join(',')
        ].join(' ').toLowerCase()
        if (filter && !haystack.includes(filter)) return false
        if (this.state.inUseOnly && usedBy(channel).length === 0 && !usageUnknown(channel)) return false
        if (this.state.conflictsOnly && !channel.conflict) return false
        return true
      })

    const grouped = {}
    channels.forEach(channel => {
      const driverName = driverDisplayName(driverMap, channel.driver)
      if (!grouped[driverName]) {
        grouped[driverName] = {
          driverName,
          driver: driverMap[channel.driver] || { id: channel.driver, name: driverName },
          channels: []
        }
      }
      grouped[driverName].channels.push(channel)
    })

    return Object.keys(grouped).sort().map(driverName => grouped[driverName])
  }

  renderFilterRow () {
    const selected = this.selectedChannels()
    const selectedCount = selected.length
    const batchDrivers = this.props.drivers || []
    return (
      <div className='connectors-filter-row'>
        <Input
          type='search'
          className='connectors-search'
          placeholder='Search name, pin, or driver'
          value={this.state.filter}
          onChange={this.handleFilterChange}
          aria-label='Search connectors'
        />
        <label className='connectors-toggle'>
          <input type='checkbox' checked={this.state.inUseOnly} onChange={this.handleInUseOnlyToggle} />
          <span>In use</span>
        </label>
        <label className='connectors-toggle'>
          <input type='checkbox' checked={this.state.conflictsOnly} onChange={this.handleConflictsOnlyToggle} />
          <span>Conflicts</span>
        </label>
        <Button variant='primary' className='connectors-add' data-testid='smoke-connector-add' onClick={() => this.openCreate()}>Add connector</Button>
        {selectedCount > 0
          ? (
            <div className='connectors-selection-row' role='group' aria-label='Selected connectors'>
              <span className='connectors-selection-count' role='status'>{selectedCount} selected</span>
              <Select
                className='connectors-batch-driver'
                value={this.state.batchDriver}
                onChange={this.handleBatchDriverChange}
                aria-label='Move selected to driver'
              >
                <option value=''>Move to driver</option>
                {batchDrivers.map(driver => <option key={driver.id} value={driver.id}>{driver.name}</option>)}
              </Select>
              <Button variant='secondary' disabled={!this.state.batchDriver} onClick={this.handleBatchMove}>Move</Button>
              {selectedCount === 1
                ? <Button variant='secondary' data-testid='smoke-connector-edit' onClick={this.handleOpenEdit}>Edit</Button>
                : null}
              <Button variant='danger' data-testid='smoke-connector-delete' onClick={this.handleBatchDelete}>Delete {selectedCount}</Button>
              <Button variant='ghost' data-testid='smoke-connector-clear' onClick={this.handleClearSelection}>Clear</Button>
            </div>
            )
          : null}
      </div>
    )
  }

  renderChannelList (channels) {
    return (
      <List className='connector-channel-list' density='compact'>
        {channels.map(channel => {
          const selected = !!this.state.selected[selectedKey(channel)]
          return (
            <ListItem
              key={selectedKey(channel)}
              action={(
                <Menu
                  buttonAriaLabel={'Actions for ' + channel.name}
                  buttonLabel={<span aria-hidden='true'><FaEllipsisVertical /></span>}
                  items={[
                    { label: i18n.t('edit'), onSelect: () => this.handleEditChannel(channel) },
                    { label: i18n.t('delete'), onSelect: () => this.handleDeleteChannel(channel) }
                  ]}
                />
              )}
            >
              <button
                type='button'
                className={'connector-list-row' + (selected ? ' selected' : '') + (channel.conflict ? ' connector-conflict' : '')}
                data-testid={'smoke-connector-row-' + channel.name}
                aria-pressed={selected}
                onClick={() => this.toggleSelection(channel)}
              >
                <span className='connector-status-dot' />
                <span className='connector-list-main'>
                  <strong>{channel.name}</strong>
                  <small>
                    {CONNECTOR_KINDS[channel.kind].label} - pin {(channel.pins || []).join(', ')}
                    {usedBy(channel).length > 0 ? ' · ' + usedBy(channel).join(', ') : null}
                  </small>
                </span>
                {usedBy(channel).length > 0
                  ? <span className='connector-badge'>in use</span>
                  : usageUnknown(channel)
                    ? <span className='connector-badge warning' title='reef-pi could not tell what uses this connector'>use unknown</span>
                    : <span className='connector-badge available'>available</span>}
                {channel.conflict ? <span className='connector-badge warning'>conflict</span> : null}
              </button>
            </ListItem>
          )
        })}
      </List>
    )
  }

  renderChannelGrid (channels) {
    return (
      <div className='connector-channel-grid'>
        {channels.map(channel => {
          const selected = !!this.state.selected[selectedKey(channel)]
          return (
            <button
              type='button'
              key={selectedKey(channel)}
              className={'connector-channel-cell' + (selected ? ' selected' : '') + (channel.conflict ? ' connector-conflict' : '') + (channel.placeholder ? ' available' : '')}
              data-testid={'smoke-connector-cell-' + (channel.placeholder ? 'available-' : '') + channel.kind + '-' + (channel.pins || [])[0]}
              aria-pressed={channel.placeholder ? undefined : selected}
              onClick={() => this.handleChannelClick(channel)}
              title={channel.placeholder ? 'Add ' + CONNECTOR_KINDS[channel.kind].label.toLowerCase() : [channel.name].concat(usedBy(channel)).join(' · ')}
            >
              <span className='connector-cell-pin'>{channelDisplayName(channel)}</span>
              <span className='connector-status-dot' />
              <span className='connector-cell-kind'>{CONNECTOR_KINDS[channel.kind].label}</span>
            </button>
          )
        })}
      </div>
    )
  }

  renderGroup (group) {
    const open = this.state.openGroups[group.driverName] !== false
    const counts = groupCounts(group)
    const driverName = String(group.driverName || group.driver.id || '').toLowerCase()
    const highCount = Math.max(pinmapEntryCount(group.driver), group.channels.length) > 8 && driverName.includes('pca9685')
    const hasConflict = group.channels.some(channel => channel.conflict)
    return (
      <section className='connector-group' key={group.driverName}>
        <div className='connector-group-header'>
          <button
            type='button'
            className='connector-group-toggle'
            aria-expanded={open}
            onClick={() => this.toggleGroup(group.driverName)}
          >
            <span className='connector-group-title'>{group.driverName}</span>
            <span className='connector-count-pill'>{counts.assigned} / {counts.total} pins assigned</span>
            {/* When every connector is in use, each row already says so (#3618). */}
            {counts.inUse < counts.connectors
              ? <span className='connector-count-pill'>{counts.inUse} of {counts.connectors} connectors in use</span>
              : null}
            {hasConflict ? <span className='connector-badge warning'>conflicts</span> : null}
            <span className='connector-group-caret' aria-hidden='true'>{open ? <FaChevronUp /> : <FaChevronDown />}</span>
          </button>
          <Button
            variant='ghost'
            className='connector-group-add'
            data-testid={'smoke-connector-add-' + group.driverName}
            onClick={() => this.openCreate(group.driver)}
          >+ Add
          </Button>
        </div>
        {open
          ? highCount
            ? this.renderChannelGrid(gridChannelsForGroup(group))
            : this.renderChannelList(group.channels)
          : null}
      </section>
    )
  }

  renderForm () {
    const form = this.state.form
    if (!form) return null
    return (
      <section className='connector-form-panel' aria-label={form.mode === 'edit' ? 'Edit connector' : 'Add connector'}>
        <ConnectorForm
          key={form.key}
          mode={form.mode}
          kind={form.kind}
          drivers={this.props.drivers}
          initial={form.initial}
          onSubmit={this.handleFormSubmit}
          onCancel={this.handleCloseForm}
        />
      </section>
    )
  }

  render () {
    if (this.props.drivers === undefined ||
          this.props.drivers.length === 0) {
      return (
        <div className='reefpi-view'>
          {i18n.t('loading')}
        </div>
      )
    }
    const groups = this.groups()
    return (
      <div className='connectors-shell'>
        {this.renderFilterRow()}
        {this.renderForm()}
        <div className='connector-groups'>
          {groups.length > 0
            ? groups.map(group => this.renderGroup(group))
            : <div className='connector-empty-state'>No connectors match the current filters.</div>}
        </div>
      </div>
    )
  }
}

export const mapStateToProps = state => {
  return {
    drivers: state.drivers,
    outlets: state.outlets,
    inlets: state.inlets,
    jacks: state.jacks,
    analog_inputs: state.analog_inputs
  }
}

export const mapDispatchToProps = dispatch => {
  return {
    fetchDrivers: () => dispatch(fetchDrivers()),
    fetchOutlets: () => dispatch(fetchOutlets()),
    fetchInlets: () => dispatch(fetchInlets()),
    fetchJacks: () => dispatch(fetchJacks()),
    fetchAnalogInputs: () => dispatch(fetchAnalogInputs()),
    deleteOutlet: id => dispatch(deleteOutlet(id)),
    deleteInlet: id => dispatch(deleteInlet(id)),
    deleteJack: id => dispatch(deleteJack(id)),
    deleteAnalogInput: id => dispatch(deleteAnalogInput(id)),
    createOutlet: outlet => dispatch(createOutlet(outlet)),
    createInlet: inlet => dispatch(createInlet(inlet)),
    createJack: jack => dispatch(createJack(jack)),
    createAnalogInput: analogInput => dispatch(createAnalogInput(analogInput)),
    updateOutlet: (id, outlet) => dispatch(updateOutlet(id, outlet)),
    updateInlet: (id, inlet) => dispatch(updateInlet(id, inlet)),
    updateJack: (id, jack) => dispatch(updateJack(id, jack)),
    updateAnalogInput: (id, analogInput) => dispatch(updateAnalogInput(id, analogInput))
  }
}

const Connectors = connect(
  mapStateToProps,
  mapDispatchToProps
)(connectors)
export { connectors as RawConnectors }
export default Connectors
