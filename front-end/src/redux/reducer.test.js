import { rootReducer } from './reducer'
import { configureStore } from './store'
import { createInitialState } from './state'

function getPayload () {
  return {
    foo: 'bar',
    id: 1,
    data: 'foobar:data',
    usage: 'foobar:usage',
    readings: 'foobar:readings'
  }
}

function getState () {
  return {
    ...createInitialState(),
    camera: {},
    ato_usage: {},
    macro_usage: {},
    tc_usage: {},
    ph_readings: {}
  }
}

function getNestedState () {
  return {
    ...createInitialState(),
    ato_usage: { existing: 'value' },
    camera: {
      config: { existing: true },
      images: ['one'],
      latest: 'latest',
      imagesStatus: 'idle',
      imagesError: null,
      captureStatus: 'idle',
      captureError: null
    }
  }
}

describe('Redux Reducer', () => {
  it('Store', () => {
    const firstStore = configureStore()
    const secondStore = configureStore()
    expect(firstStore).not.toBe(secondStore)
  })

  it('reducer', () => {
    console.log = jest.fn()
    let result
    result = rootReducer(getState(), { type: 'ERRORS_LOADED', payload: getPayload() })
    expect(result).toEqual({ ...getState(), errors: getPayload() })
    result = rootReducer(getState(), { type: 'INFO_LOADED', payload: getPayload() })
    expect(result).toEqual({ ...getState(), info: getPayload() })
    result = rootReducer(getState(), { type: 'TELEMETRY_LOADED', payload: getPayload() })
    expect(result).toEqual({ ...getState(), telemetry: getPayload() })
    result = rootReducer(getState(), { type: 'TIMERS_LOADED', payload: getPayload() })
    expect(result).toEqual({ ...getState(), timers: getPayload() })
    result = rootReducer(getState(), { type: 'ATOS_LOADED', payload: getPayload() })
    expect(result).toEqual({ ...getState(), atos: getPayload(), loaded: { atos: true } })
    result = rootReducer(getState(), { type: 'ATO_LOADED', payload: getPayload() })
    expect(result).toEqual({ ...getState(), config: getPayload() })
    result = rootReducer(getState(), { type: 'ATO_USAGE_LOADED', payload: getPayload() })
    expect(result).toEqual({ ...getState(), ato_usage: { 1: 'foobar:data' } })
    result = rootReducer(getState(), { type: 'MACROS_LOADED', payload: getPayload() })
    expect(result).toEqual({ ...getState(), macros: getPayload() })
    result = rootReducer(getState(), { type: 'MACRO_USAGE_LOADED', payload: getPayload() })
    expect(result).toEqual({ ...getState(), macro_usage: { 1: 'foobar:data' } })
    result = rootReducer(getState(), { type: 'TCS_LOADED', payload: getPayload() })
    expect(result).toEqual({ ...getState(), tcs: getPayload(), loaded: { tcs: true } })
    result = rootReducer(getState(), { type: 'TC_SENSORS_LOADED', payload: getPayload() })
    expect(result).toEqual({ ...getState(), tc_sensors: getPayload() })
    result = rootReducer(getState(), { type: 'TC_USAGE_LOADED', payload: getPayload() })
    expect(result).toEqual({ ...getState(), tc_usage: { 1: 'foobar:usage' } })
    result = rootReducer(getState(), { type: 'LIGHTS_LOADED', payload: getPayload() })
    expect(result).toEqual({ ...getState(), lights: getPayload(), loaded: { lights: true } })
    result = rootReducer(getState(), { type: 'DASHBOARD_LOADED', payload: getPayload() })
    expect(result).toEqual({ ...getState(), dashboard: getPayload() })
    result = rootReducer(getState(), { type: 'PH_PROBES_LOADED', payload: getPayload() })
    expect(result).toEqual({ ...getState(), phprobes: getPayload(), loaded: { phprobes: true } })
    result = rootReducer(getState(), { type: 'PH_PROBE_READINGS_LOADED', payload: getPayload() })
    expect(result).toEqual({ ...getState(), ph_readings: { 1: 'foobar:readings' }, ph_history_errors: { 1: null } })
    result = rootReducer(result, { type: 'PH_HISTORY_FAILED', payload: { id: '1', error: 'unavailable' } })
    expect(result.ph_readings[1]).toBe('foobar:readings')
    expect(result.ph_history_errors[1]).toBe('unavailable')
    result = rootReducer(result, { type: 'PH_PROBE_READINGS_LOADED', payload: getPayload() })
    expect(result.ph_history_errors[1]).toBeNull()
    result = rootReducer(getState(), { type: 'CAPABILITIES_LOADED', payload: getPayload() })
    expect(result).toEqual({ ...getState(), capabilities: getPayload() })
    result = rootReducer(getState(), { type: 'SETTINGS_LOADED', payload: getPayload() })
    expect(result).toEqual({ ...getState(), settings: getPayload() })
    result = rootReducer(getState(), { type: 'JACKS_LOADED', payload: getPayload() })
    expect(result).toEqual({ ...getState(), jacks: getPayload() })
    result = rootReducer(getState(), { type: 'INLETS_LOADED', payload: getPayload() })
    expect(result).toEqual({ ...getState(), inlets: getPayload() })
    result = rootReducer(getState(), { type: 'OUTLETS_LOADED', payload: getPayload() })
    expect(result).toEqual({ ...getState(), outlets: getPayload() })
    result = rootReducer(getState(), { type: 'EQUIPMENTS_LOADED', payload: getPayload() })
    expect(result).toEqual({ ...getState(), equipment: getPayload() })
    result = rootReducer(getState(), { type: 'HEALTH_STATS_LOADED', payload: getPayload() })
    expect(result).toEqual({ ...getState(), health_stats: getPayload() })
    result = rootReducer(getState(), { type: 'DISPLAY_LOADED', payload: getPayload() })
    expect(result).toEqual({ ...getState(), display: getPayload() })
    result = rootReducer(getState(), { type: 'IMAGES_LOADED', payload: getPayload() })
    expect(result).toEqual({ ...getState(), camera: { images: getPayload(), imagesStatus: 'ready', imagesError: null } })
    result = rootReducer(getState(), { type: 'LATEST_IMAGE_LOADED', payload: getPayload() })
    expect(result).toEqual({ ...getState(), camera: { latest: getPayload() } })
    result = rootReducer(getState(), { type: 'CAMERA_CONFIG_LOADED', payload: getPayload() })
    expect(result).toEqual({ ...getState(), camera: { config: getPayload() } })
    result = rootReducer(getState(), { type: 'DOSING_PUMPS_LOADED', payload: getPayload() })
    expect(result).toEqual({ ...getState(), dosers: getPayload(), loaded: { dosers: true } })
    result = rootReducer(getState(), { type: 'ERRORS_LOADED', payload: getPayload() })
    expect(result).toEqual({ ...getState(), errors: getPayload() })
    result = rootReducer(getState(), { type: 'CREDS_UPDATED' })
    expect(result).toEqual(getState())
    result = rootReducer(getState(), { type: 'EQUIPMENT_UPDATED' })
    expect(result).toEqual(getState())
    result = rootReducer(getState(), { type: 'RELOADED' })
    expect(result).toEqual(getState())
    result = rootReducer(getState(), { type: 'REBOOTED' })
    expect(result).toEqual(getState())
    result = rootReducer(getState(), { type: 'POWER_OFFED' })
    expect(result).toEqual(getState())
    result = rootReducer(getState(), { type: 'DASHBOARD_UPDATED' })
    expect(result).toEqual(getState())
    result = rootReducer(getState(), { type: 'SETTINGS_UPDATED' })
    expect(result).toEqual(getState())
    result = rootReducer(getState(), { type: 'DISPLAY_SWITCHED' })
    expect(result).toEqual(getState())
    result = rootReducer(getState(), { type: 'BRIGHTNESS_SET' })
    expect(result).toEqual(getState())
    result = rootReducer(getState(), { type: 'DOSING_PUMP_CREATED' })
    expect(result).toEqual(getState())
    result = rootReducer(getState(), { type: 'DOSING_PUMP_DELETED' })
    expect(result).toEqual(getState())
    result = rootReducer(getState(), { type: 'DOSING_PUMP_CALIBRATED' })
    expect(result).toEqual(getState())
    result = rootReducer(getState(), { type: 'ATO_UPDATED' })
    expect(result).toEqual(getState())
    result = rootReducer(getState(), { type: 'ATO_DELETED' })
    expect(result).toEqual(getState())
    result = rootReducer(getState(), { type: 'MACRO_UPDATED' })
    expect(result).toEqual(getState())
    result = rootReducer(getState(), { type: 'MACRO_DELETED' })
    expect(result).toEqual(getState())
    result = rootReducer(getState(), { type: 'DOSING_PUMP_SCHEDULE_UPDATED' })
    expect(result).toEqual(getState())
    result = rootReducer(getState(), { type: 'TIMER_CREATED' })
    expect(result).toEqual(getState())
    result = rootReducer(getState(), { type: 'TIMER_DELETED' })
    expect(result).toEqual(getState())
    result = rootReducer(getState(), { type: 'MACRO_RUN' })
    expect(result).toEqual(getState())
    result = rootReducer(getState(), { type: 'API_FAILURE' })
    expect(result).toEqual(getState())
    result = rootReducer(getState(), { type: 'TELEMETRY_TEST_MESSAGE_SENT' })
    expect(result).toEqual(getState())
    result = rootReducer(getState(), { type: 'foo' })
    expect(result).toEqual(getState())
    expect(console.log.mock.calls.length).toBe(1)
  })

  it('does not mutate nested state objects', () => {
    const state = getNestedState()

    rootReducer(state, { type: 'ATO_USAGE_LOADED', payload: { id: 1, data: 'updated' } })
    expect(state.ato_usage).toEqual({ existing: 'value' })

    rootReducer(state, { type: 'CAMERA_CONFIG_LOADED', payload: { foo: 'bar' } })
    expect(state.camera).toEqual({
      config: { existing: true },
      images: ['one'],
      latest: 'latest',
      imagesStatus: 'idle',
      imagesError: null,
      captureStatus: 'idle',
      captureError: null
    })
  })

  it('initializes camera request lifecycle state', () => {
    expect(createInitialState().camera).toEqual({
      config: {},
      latest: undefined,
      images: [],
      imagesStatus: 'idle',
      imagesError: null,
      captureStatus: 'idle',
      captureError: null
    })
  })

  it.each([
    ['CAMERA_IMAGES_LOADING', undefined, { imagesStatus: 'loading', imagesError: null }],
    ['CAMERA_IMAGES_FAILED', true, { imagesStatus: 'error', imagesError: true }],
    ['CAMERA_CAPTURE_LOADING', undefined, { captureStatus: 'loading', captureError: null }],
    ['CAMERA_CAPTURE_SUCCEEDED', undefined, { captureStatus: 'ready', captureError: null }],
    ['CAMERA_CAPTURE_FAILED', true, { captureStatus: 'error', captureError: true }]
  ])('handles %s without changing cached camera data', (type, payload, expected) => {
    const state = getNestedState()
    const previousCamera = state.camera
    const previousSnapshot = { ...previousCamera, images: previousCamera.images.slice(), config: { ...previousCamera.config } }
    const result = rootReducer(state, { type, payload })

    expect(result.camera).toEqual({ ...previousCamera, ...expected })
    expect(result.camera).not.toBe(previousCamera)
    expect(state.camera).toEqual(previousSnapshot)
    expect(result.camera.images).toBe(previousCamera.images)
    expect(result.camera.config).toBe(previousCamera.config)
    expect(result.camera.latest).toBe(previousCamera.latest)
  })

  it('marks images ready while preserving other camera data and prior state', () => {
    const state = getNestedState()
    const previousCamera = state.camera
    const result = rootReducer(state, { type: 'IMAGES_LOADED', payload: ['two'] })

    expect(result.camera).toEqual({ ...previousCamera, images: ['two'], imagesStatus: 'ready', imagesError: null })
    expect(result.camera).not.toBe(previousCamera)
    expect(state.camera.images).toEqual(['one'])
    expect(result.camera.config).toBe(previousCamera.config)
    expect(result.camera.latest).toBe(previousCamera.latest)
  })

  it('adds and deletes logs without mutating existing logs', () => {
    const logs = [
      { ts: '2020-01-02T00:00:00Z', message: 'keep me' },
      { ts: '2020-01-03T00:00:00Z', message: 'delete me' }
    ]
    const state = {
      ...getState(),
      logs
    }
    const addedLog = { ts: '2020-01-01T00:00:00Z', message: 'added' }

    let result = rootReducer(state, { type: 'LOG_ADDED', payload: addedLog })
    expect(result.logs).toEqual([addedLog].concat(logs))
    expect(result.logs).not.toBe(logs)
    expect(state.logs).toEqual(logs)

    result = rootReducer(state, { type: 'LOG_DELETED', payload: { ts: '2020-01-03T00:00:00Z' } })
    expect(result.logs).toEqual([{ ts: '2020-01-02T00:00:00Z', message: 'keep me' }])
    expect(result.logs).not.toBe(logs)
    expect(state.logs).toEqual(logs)
  })

  it('adds and deletes alerts without mutating existing alerts', () => {
    const alerts = [
      { ts: '2020-01-02T00:00:00Z', message: 'keep me' },
      { ts: '2020-01-03T00:00:00Z', message: 'delete me' }
    ]
    const state = {
      ...getState(),
      alerts
    }
    const addedAlert = { ts: '2020-01-01T00:00:00Z', message: 'added' }

    let result = rootReducer(state, { type: 'ALERT_ADDED', payload: addedAlert })
    expect(result.alerts).toEqual([addedAlert].concat(alerts))
    expect(result.alerts).not.toBe(alerts)
    expect(state.alerts).toEqual(alerts)

    result = rootReducer(state, { type: 'ALERT_DELETED', payload: { ts: '2020-01-03T00:00:00Z' } })
    expect(result.alerts).toEqual([{ ts: '2020-01-02T00:00:00Z', message: 'keep me' }])
    expect(result.alerts).not.toBe(alerts)
    expect(state.alerts).toEqual(alerts)
  })

  it('remembers which item lists have loaded, keeping earlier ones (#3615)', () => {
    let state = rootReducer(undefined, { type: 'DOSING_PUMPS_LOADED', payload: [] })
    expect(state.loaded).toEqual({ dosers: true })
    state = rootReducer(state, { type: 'TCS_LOADED', payload: [] })
    expect(state.loaded).toEqual({ dosers: true, tcs: true })
    expect(rootReducer(state, { type: 'TCS_LOADED', payload: [] }).loaded).toBe(state.loaded)
  })

  it('handles reducer action cases that load usage, readings, and connector state', () => {
    const cases = [
      {
        type: 'DOSER_USAGE_LOADED',
        payload: { id: 1, data: 'doser:usage' },
        expected: { doser_usage: { 1: 'doser:usage' } }
      },
      {
        type: 'LIGHT_USAGE_LOADED',
        payload: { id: 2, usage: 'light:usage' },
        expected: { light_usage: { 2: 'light:usage' } }
      },
      {
        type: 'PH_PROBE_READING_COMPLETE',
        payload: { id: 3, reading: 'ph:reading' },
        expected: { ph_reading: { 3: 'ph:reading' } }
      },
      {
        type: 'TC_READING_COMPLETE',
        payload: { id: 4, reading: 'tc:reading' },
        expected: { tc_reading: { 4: 'tc:reading' } }
      },
      {
        type: 'DRIVERS_LOADED',
        payload: [{ id: 'driver-1' }],
        expected: { drivers: [{ id: 'driver-1' }] }
      },
      {
        type: 'DRIVER_OPTIONS_LOADED',
        payload: { rpi: [] },
        expected: { driverOptions: { rpi: [] } }
      },
      {
        type: 'ANALOG_INPUTS_LOADED',
        payload: [{ id: 'analog-input-1' }],
        expected: { analog_inputs: [{ id: 'analog-input-1' }] }
      },
      {
        type: 'JOURNALS_LOADED',
        payload: [{ id: 'journal-1' }],
        expected: { journals: [{ id: 'journal-1' }], loaded: { journals: true } }
      },
      {
        type: 'JOURNAL_USAGE_LOADED',
        payload: { id: 5, data: 'journal:usage' },
        expected: { journal_usage: { 5: 'journal:usage' } }
      }
    ]

    cases.forEach(({ type, payload, expected }) => {
      expect(rootReducer(getState(), { type, payload })).toEqual({
        ...getState(),
        ...expected
      })
    })
  })
})
