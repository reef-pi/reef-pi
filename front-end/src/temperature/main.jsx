import React, { useState } from 'react'
import TemperatureForm from './temperature_form'
import { fetchSensors, createTC, deleteTC, updateTC, fetchTCs, fetchTCUsage, readTC, calibrateTemperature } from 'redux/actions/tcs'
import { connect } from 'react-redux'
import { fetchEquipment } from 'redux/actions/equipment'
import { fetchAnalogInputs } from 'redux/actions/analog_inputs'
import Collapsible from '../ui_components/collapsible'
import CollapsibleList from '../ui_components/collapsible_list'
import CalibrationModal from './calibration_modal'
import i18next from 'i18next'
import { confirm } from 'utils/confirm'
import { SortByName } from 'utils/sort_by_name'
import { configuredRange } from 'utils/configured_range'
import { probeSamples } from 'utils/probe_samples'
import RangeSelector from '../../design-system/ui_kits/reef-pi-app/primitives/RangeSelector'
import Sparkline from '../../design-system/ui_kits/reef-pi-app/primitives/Sparkline'
import ThresholdGauge from '../../design-system/ui_kits/reef-pi-app/primitives/ThresholdGauge'
import Button from '../../design-system/ui_kits/reef-pi-app/primitives/Button'
import { List, ListItem } from '../../design-system/ui_kits/reef-pi-app/primitives/List'
import AddToggle from '../ui_components/add_toggle'
import ControllerSummary from '../ui_components/controller_summary'

const RANGE_MS = { '1h': 3600000, '6h': 21600000, '1d': 86400000, '7d': 604800000, '30d': 2592000000 }

function temperatureSeries (usage, cutoff) {
  const current = probeSamples(usage?.current, cutoff)
  const historical = probeSamples(usage?.historical, cutoff)
  // Prefer individual samples wherever they overlap hourly averages.
  return {
    points: historical.points.filter(d => !current.points.length || d.t < current.points[0].t).concat(current.points),
    invalid: current.invalid || historical.invalid
  }
}

export function temperaturePoints (usage, cutoff) {
  return temperatureSeries(usage, cutoff).points
}

function useStaleReading (time, period) {
  // Stored times have minute resolution. Allow that rounding plus two sample intervals.
  const expires = time + 60000 + 2000 * (Number(period) || 60)
  const [tick, setTick] = useState(0)
  React.useEffect(() => {
    if (!Number.isFinite(expires)) return
    const remaining = expires - Date.now()
    if (remaining <= 0) return
    const timer = setTimeout(() => setTick(n => n + 1), Math.min(remaining, 2147483647))
    return () => clearTimeout(timer)
  }, [expires, tick])
  return Date.now() >= expires
}

function TemperaturePrimitives ({ probe, usage, currentReading, live }) {
  const [range, setRange] = useState('1d')

  const cutoff = Date.now() - (RANGE_MS[range] || RANGE_MS['1d'])
  const { points: history, invalid } = temperatureSeries(usage, 0)
  const points = history.filter(point => point.t >= cutoff)
  const last = history[history.length - 1]
  const direct = live ? live.value : currentReading
  const validLive = Number.isFinite(direct)
  const invalidReading = invalid || (direct !== undefined && !validLive)
  const useDirect = validLive && (!last || !probe.enable || live?.time > last.t)
  const latestValue = useDirect ? direct : last?.v
  const observedAt = useDirect ? live?.time : last?.t
  const readFailed = live?.failed && (!last || live.time >= last.t)
  const stale = useStaleReading(observedAt, probe.period)
  const source = useDirect
    ? i18next.t('temperature:direct', { defaultValue: 'Direct reading' })
    : i18next.t('temperature:recorded', { defaultValue: 'Last recorded' })
  const unit = probe.fahrenheit ? '°F' : '°C'
  const safe = probe.control === false ? null : configuredRange(probe.min, probe.max)
  const warn = probe.notify?.enable ? configuredRange(probe.notify.min, probe.notify.max) : null

  return (
    <div style={{ padding: 'var(--reefpi-space-xs) 0' }}>
      {invalidReading && (
        <p role='status'>
          {i18next.t('temperature:invalid_reading', { defaultValue: 'Invalid reading ignored.' })}
        </p>
      )}
      {readFailed && <p role='status'>{i18next.t('temperature:offline', { defaultValue: 'Live reading unavailable' })}</p>}
      {observedAt != null && (
        <p>
          {stale ? i18next.t('temperature:stale', { defaultValue: 'Stale' }) + ' · ' : null}
          {source} · <time dateTime={new Date(observedAt).toISOString()}>{new Date(observedAt).toLocaleString()}</time>
        </p>
      )}
      <RangeSelector value={range} onChange={setRange} compact scope={`temp-${probe.id}`} />
      {points.length > 0
        ? (
          <div style={{ marginTop: 'var(--reefpi-space-xs)' }}>
            <Sparkline
              points={points}
              stroke='var(--reefpi-color-brand)'
              fill='var(--reefpi-color-brand)'
              band={safe}
              height={56}
              hover
            />
          </div>
          )
        : !last && !readFailed && !invalidReading && !validLive && <p className='reefpi-controller-empty'>{i18next.t('temperature:empty_readings', { defaultValue: 'No temperature readings yet. Data appears after the first successful sample.' })}</p>}
      {latestValue != null && (
        <div style={{ marginTop: 'var(--reefpi-space-xs)' }}>
          {safe || warn
            ? <ThresholdGauge value={latestValue} safe={safe} warn={warn} unit={unit} label={probe.name} />
            : <span>{latestValue} {unit}</span>}
        </div>
      )}
    </div>
  )
}

const enabledLabel = value => i18next.t(value ? 'enabled' : 'disabled')

const namedTarget = (id, items = []) => {
  if (!id) return i18next.t('not_configured', { defaultValue: 'Not configured' })
  if (typeof id === 'object') return id.name || id.id || i18next.t('configured', { defaultValue: 'Configured' })
  return items.find(item => item.id === id)?.name || id
}

export function TemperatureSummary ({ probe, usage, currentReading, live, analogInputs, equipment, macros }) {
  const unit = probe.fahrenheit ? '°F' : '°C'
  const source = probe.sensor || namedTarget(probe.analog_input, analogInputs)
  const controlTargets = probe.is_macro ? macros : equipment
  const control = probe.control
    ? (probe.is_macro ? i18next.t('temperature:controlmacro') : i18next.t('temperature:controlequipment'))
    : i18next.t('temperature:monitoring_only', { defaultValue: 'Monitoring only' })
  const chart = probe.chart || {}
  const alertText = probe.notify && probe.notify.enable
    ? `${probe.notify.min}–${probe.notify.max} ${unit}`
    : i18next.t('disabled')

  return (
    <ControllerSummary
      sections={[
        {
          title: i18next.t('temperature:sensor_sampling', { defaultValue: 'Sensor & sampling' }),
          items: [
            { label: i18next.t('temperature:source', { defaultValue: 'Source' }), value: source },
            { label: i18next.t('temperature:unit'), value: probe.fahrenheit ? i18next.t('temperature:fahrenheit') : i18next.t('temperature:celsius') },
            { label: i18next.t('temperature:check_frequency'), value: probe.period ? `${probe.period} s` : undefined },
            { label: i18next.t('one_shot'), value: enabledLabel(probe.one_shot) }
          ]
        },
        {
          title: i18next.t('temperature:visualization_alerts', { defaultValue: 'Visualization & alerts' }),
          items: [
            { label: i18next.t('temperature:chart_range', { defaultValue: 'Chart range' }), value: configuredRange(chart.ymin, chart.ymax) ? `${chart.ymin}–${chart.ymax} ${unit}` : undefined },
            { label: i18next.t('temperature:alert_range', { defaultValue: 'Alert range' }), value: alertText }
          ]
        },
        {
          title: i18next.t('temperature:control_safety', { defaultValue: 'Control & safety' }),
          items: [
            { label: i18next.t('temperature:control'), value: control },
            { label: i18next.t('temperature:lower_function'), value: namedTarget(probe.heater, controlTargets) },
            { label: i18next.t('temperature:upper_function'), value: namedTarget(probe.cooler, controlTargets) },
            { label: i18next.t('temperature:fail_safe'), value: enabledLabel(probe.fail_safe) }
          ]
        }
      ]}
    >
      <TemperaturePrimitives live={live} probe={probe} usage={usage} currentReading={currentReading} />
    </ControllerSummary>
  )
}

export class RawTemperatureMain extends React.Component {
  constructor (props) {
    super(props)
    this.state = {
      live: {},
      addProbe: false,
      showCalibrate: false,
      currentProbe: null,
      defaultCalibrationPoint: ''
    }
    this.probeTimers = new Map()
    this.probeList = this.probeList.bind(this)
    this.handleToggleAddProbeDiv = this.handleToggleAddProbeDiv.bind(this)
    this.handleDelete = this.handleDelete.bind(this)
    // for future use
    // this.handleReset = this.handleReset.bind(this)
    this.handleCreate = this.handleCreate.bind(this)
    this.handleUpdate = this.handleUpdate.bind(this)
    this.dismissModal = this.dismissModal.bind(this)
    this.handleCalibrate = this.handleCalibrate.bind(this)
  }

  componentDidMount () {
    this.props.fetchSensors()
    this.props.fetchTCs()
    this.props.fetchEquipment()
    this.props.fetchAnalogInputs()
    this.syncProbes()
  }

  componentDidUpdate (previous) {
    if (previous.probes !== this.props.probes) this.syncProbes()
  }

  componentWillUnmount () {
    this.probeTimers.forEach(({ timer }) => clearInterval(timer))
    this.probeTimers.clear()
  }

  syncProbes () {
    const ids = new Set(this.props.probes.map(p => p.id))
    this.probeTimers.forEach(({ timer }, id) => {
      if (!ids.has(id)) {
        clearInterval(timer)
        this.probeTimers.delete(id)
      }
    })
    this.props.probes.forEach(({ id, sensor, analog_input: analog, fahrenheit, enable, period }) => {
      const key = JSON.stringify([sensor, analog, fahrenheit, enable, period])
      const previous = this.probeTimers.get(id)
      if (previous?.key === key) return
      clearInterval(previous?.timer)
      const refresh = () => this.props.fetchTCUsage(id)
      const timer = enable ? setInterval(refresh, Math.max(5, Number(period) || 60) * 1000) : null
      const entry = { key, timer }
      this.probeTimers.set(id, entry)
      const publish = live => {
        if (this.probeTimers.get(id) !== entry) return
        this.setState(state => ({ live: { ...state.live, [id]: live } }))
      }
      publish({ pending: true })
      Promise.resolve(this.props.readTC(id)).then(action => {
        publish({ time: Date.now(), value: action?.payload?.reading, failed: action?.type !== 'TC_READING_COMPLETE' })
      }, () => publish({ time: Date.now(), failed: true }))
      refresh()
    })
  }

  handleToggleAddProbeDiv () {
    this.setState({
      addProbe: !this.state.addProbe
    })
  }

  valuesToProbe (values) {
    const payload = {
      name: values.name,
      enable: values.enable,
      control: (values.control === 'macro' || values.control === 'equipment'),
      is_macro: (values.control === 'macro'),
      one_shot: values.one_shot,
      fail_safe: values.fail_safe,
      heater: values.heater,
      cooler: values.cooler,
      min: parseFloat(values.min),
      max: parseFloat(values.max),
      hysteresis: parseFloat(values.hysteresis),
      sensor: values.sensor,
      analog_input: values.analog_input || '',
      period: parseInt(values.period),
      fahrenheit: values.fahrenheit,
      notify: {
        enable: values.alerts,
        min: parseFloat(values.minAlert),
        max: parseFloat(values.maxAlert)
      },
      chart: {
        color: values.chart.color,
        ymin: parseFloat(values.chart.ymin),
        ymax: parseFloat(values.chart.ymax)
      }
    }
    return payload
  }

  probeList () {
    return this.props.probes.slice()
      .sort((a, b) => SortByName(a, b))
      .map(probe => {
        const calibrationButton = (
          <Button
            type='button'
            name={'calibrate-probe-' + probe.id}
            variant='secondary'
            style={{ marginLeft: 'auto' }}
            onClick={e => this.calibrateProbe(e, probe)}
          >
            {i18next.t('temperature:calibrate')}
          </Button>
        )
        const handleToggleState = () => {
          probe.enable = !probe.enable
          this.props.update(probe.id, probe)
        }
        const enhancedView = (
          <TemperatureSummary
            live={this.state.live?.[probe.id]}
            probe={probe}
            usage={(this.props.tcUsage || {})[probe.id]}
            currentReading={(this.props.currentReading || {})[probe.id]}
            analogInputs={this.props.analogInputs}
            equipment={this.props.equipment}
            macros={this.props.macros}
          />
        )
        return (
          <Collapsible
            key={'panel-temperature-' + probe.id}
            name={'panel-temperature-' + probe.id}
            item={probe}
            buttons={calibrationButton}
            title={(
              <span className='reefpi-controller-title'>
                <span>{probe.name}</span>
                <span className='reefpi-controller-title__state'>{enabledLabel(probe.enable)}</span>
              </span>
            )}
            onDelete={this.handleDelete}
            onToggleState={handleToggleState}
            enabled={probe.enable}
            separateEdit
            overflowActions
            switchLabel={probe.name}
            actionsLabel={i18next.t('temperature:actions', { name: probe.name, defaultValue: `Actions for ${probe.name}` })}
          >
            {enhancedView}
            <TemperatureForm
              tc={probe}
              showChart={false}
              sensors={this.props.sensors}
              analogInputs={this.props.analogInputs}
              equipment={this.props.equipment}
              macros={this.props.macros}
              onSubmit={this.handleUpdate}
            />
          </Collapsible>
        )
      })
  }

  calibrateProbe (e, probe) {
    let defaultValue = ''
    if (probe.calibration_points && probe.calibration_points[0]) {
      defaultValue = probe.calibration_points[0].expected
    }

    this.setState({
      currentProbe: probe,
      showCalibrate: true,
      defaultCalibrationPoint: defaultValue
    })
  }

  dismissModal () {
    this.setState({ currentProbe: null, showCalibrate: false })
  }

  async handleCalibrate (probe, value) {
    const calibrationPoints = [{
      expected: value,
      observed: this.props.currentReading[probe.id]
    }]

    if (this.calibrating || !Number.isFinite(calibrationPoints[0].observed)) return false
    this.calibrating = true
    try {
      const result = await this.props.calibrateSensor(probe.id, calibrationPoints)
      if (result?.type !== 'TC_CALIBRATED') return false
      this.dismissModal()
      return true
    } catch {
      return false
    } finally {
      this.calibrating = false
    }
  }

  handleUpdate (values) {
    const payload = this.valuesToProbe(values)
    this.props.update(values.id, payload)
  }

  handleCreate (values) {
    const payload = this.valuesToProbe(values)
    this.props.create(payload)
    this.handleToggleAddProbeDiv()
  }

  // for future use :-)
  //  handleReset (probe) {
  //    const message = (
  //      <div>
  //        <p>
  //          {i18next.t('temperature:warn_reset', {name: probe.name})}
  //        </p>
  //      </div>
  //    )
  //    confirm(i18next.t('reset'), { description: message }).then(
  //      function () {
  //        this.props.reset(probe.id)
  //      }.bind(this)
  //    )
  //  }

  handleDelete (probe) {
    const message = (
      <div>
        <p>
          {i18next.t('temperature:warn_delete', { name: probe.name })}
        </p>
      </div>
    )
    confirm(i18next.t('delete'), { description: message }).then(
      function () {
        this.props.delete(probe.id)
      }.bind(this)
    )
  }

  render () {
    let newProbe = null
    if (this.state.addProbe) {
      newProbe = (
        <TemperatureForm
          sensors={this.props.sensors}
          analogInputs={this.props.analogInputs}
          equipment={this.props.equipment}
          macros={this.props.macros}
          onSubmit={this.handleCreate}
          onCancel={this.handleToggleAddProbeDiv}
        />
      )
    }

    let calibrationModal = null
    if (this.state.showCalibrate) {
      calibrationModal = (
        <CalibrationModal
          probe={this.state.currentProbe}
          currentReading={this.props.currentReading}
          defaultValue={this.state.defaultCalibrationPoint}
          readProbe={this.props.readTC}
          calibrateProbe={this.props.calibrateProbe}
          cancel={this.dismissModal}
          onSubmit={this.handleCalibrate}
        />
      )
    }

    return (
      <div>
        {calibrationModal}
        <List>
          <CollapsibleList>{this.probeList()}</CollapsibleList>
          <ListItem>
            <div>
              <AddToggle id='add_probe' testId='smoke-temperature-add-toggle' open={this.state.addProbe} onClick={this.handleToggleAddProbeDiv} />
            </div>
            {newProbe}
          </ListItem>
        </List>
      </div>
    )
  }
}

const mapStateToProps = state => {
  return {
    probes: state.tcs,
    sensors: state.tc_sensors,
    analogInputs: state.analog_inputs,
    equipment: state.equipment,
    macros: state.macros,
    currentReading: state.tc_reading,
    tcUsage: state.tc_usage || {}
  }
}

const mapDispatchToProps = dispatch => {
  return {
    fetchTCs: () => dispatch(fetchTCs()),
    fetchSensors: () => dispatch(fetchSensors()),
    fetchEquipment: () => dispatch(fetchEquipment()),
    fetchAnalogInputs: () => dispatch(fetchAnalogInputs()),
    create: t => dispatch(createTC(t)),
    delete: id => dispatch(deleteTC(id)),
    update: (id, t) => dispatch(updateTC(id, t)),
    readTC: id => dispatch(readTC(id)),
    fetchTCUsage: id => dispatch(fetchTCUsage(id)),
    calibrateSensor: (id, t) => dispatch(calibrateTemperature(id, t))
  }
}

const Main = connect(
  mapStateToProps,
  mapDispatchToProps
)(RawTemperatureMain)
export default Main
