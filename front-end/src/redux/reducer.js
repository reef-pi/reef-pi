import { createInitialState } from './state'

const updateByID = (collection = {}, id, value) => ({
  ...collection,
  [id]: value
})

const updateCamera = (camera = {}, updates) => ({
  ...camera,
  ...updates
})

// Lists the dashboard cells point at. `loaded` says which have arrived, so
// a cell can tell a deleted item from one still loading (#3615).
const listLoaded = {
  ATOS_LOADED: 'atos',
  TCS_LOADED: 'tcs',
  LIGHTS_LOADED: 'lights',
  PH_PROBES_LOADED: 'phprobes',
  DOSING_PUMPS_LOADED: 'dosers',
  JOURNALS_LOADED: 'journals'
}

export const rootReducer = (state = createInitialState(), action) => {
  const next = reduce(state, action)
  const list = listLoaded[action.type]
  if (list === undefined || next.loaded?.[list]) return next
  return { ...next, loaded: { ...next.loaded, [list]: true } }
}

const reduce = (state, action) => {
  if (action.type.startsWith('@@redux/INIT')) {
    return state
  }

  switch (action.type) {
    case 'LOG_DELETED':
      return {
        ...state,
        logs: state.logs.filter(a => {
          return action.payload.ts !== a.ts
        })
      }
    case 'LOG_ADDED':
      return { ...state, logs: [action.payload].concat(state.logs) }
    case 'ALERT_DELETED':
      return {
        ...state,
        alerts: state.alerts.filter(a => {
          return action.payload.ts !== a.ts
        })
      }
    case 'ALERT_ADDED':
      return { ...state, alerts: [action.payload].concat(state.alerts) }
    case 'ERRORS_LOADED':
      return { ...state, errors: action.payload }
    case 'INFO_LOADED':
      // A request started before a settings save can still refresh the other system details.
      if ((action.settingsRevision ?? 0) < (state.settingsRevision ?? 0)) {
        return { ...state, info: { ...action.payload, name: state.info.name } }
      }
      return { ...state, info: action.payload }
    case 'TELEMETRY_LOADED':
      return { ...state, telemetry: action.payload }
    case 'TOKENS_LOADED':
      return { ...state, tokens: action.payload }
    case 'TIMERS_LOADED':
      return { ...state, timers: action.payload }
    case 'ATOS_LOADED':
      return { ...state, atos: action.payload }
    case 'ATO_LOADED':
      return { ...state, config: action.payload }
    case 'ATO_USAGE_LOADED':
      return { ...state, ato_usage: updateByID(state.ato_usage, action.payload.id, action.payload.data) }
    case 'DOSER_USAGE_LOADED':
      return { ...state, doser_usage: updateByID(state.doser_usage, action.payload.id, action.payload.data) }
    case 'MACROS_LOADED':
      return { ...state, macros: action.payload }
    case 'MACRO_USAGE_LOADED':
      return { ...state, macro_usage: updateByID(state.macro_usage, action.payload.id, action.payload.data) }
    case 'TCS_LOADED':
      return { ...state, tcs: action.payload }
    case 'TC_SENSORS_LOADED':
      return { ...state, tc_sensors: action.payload }
    case 'TC_USAGE_LOADED':
      return { ...state, tc_usage: updateByID(state.tc_usage, action.payload.id, action.payload.usage) }
    case 'TC_READING_COMPLETE':
      return { ...state, tc_reading: updateByID(state.tc_reading, action.payload.id, action.payload.reading) }
    case 'LIGHTS_LOADED':
      return { ...state, lights: action.payload }
    case 'LIGHT_USAGE_LOADED':
      return { ...state, light_usage: updateByID(state.light_usage, action.payload.id, action.payload.usage) }
    case 'DASHBOARD_LOADED':
      return { ...state, dashboard: action.payload }
    case 'PH_PROBES_LOADED':
      return { ...state, phprobes: action.payload }
    case 'PH_HISTORY_FAILED':
      return { ...state, ph_history_errors: updateByID(state.ph_history_errors, action.payload.id, action.payload.error) }
    case 'PH_PROBE_READINGS_LOADED':
      return {
        ...state,
        ph_history_errors: updateByID(state.ph_history_errors, action.payload.id, null),
        ph_readings: updateByID(state.ph_readings, action.payload.id, action.payload.readings)
      }
    case 'PH_PROBE_READING_COMPLETE':
      return { ...state, ph_reading: updateByID(state.ph_reading, action.payload.id, action.payload.reading) }
    case 'CAPABILITIES_LOADED':
      return { ...state, capabilities: action.payload }
    case 'SETTINGS_UPDATED':
      if (!action.payload) return state
      return {
        ...state,
        settingsRevision: (state.settingsRevision ?? 0) + 1,
        settings: action.payload,
        info: { ...state.info, name: action.payload.name }
      }
    case 'SETTINGS_LOADED':
      return { ...state, settings: action.payload }
    case 'DRIVERS_LOADED':
      return { ...state, drivers: action.payload }
    case 'DRIVER_OPTIONS_LOADED':
      return { ...state, driverOptions: action.payload }
    case 'JACKS_LOADED':
      return { ...state, jacks: action.payload }
    case 'ANALOG_INPUTS_LOADED':
      return { ...state, analog_inputs: action.payload }
    case 'INLETS_LOADED':
      return { ...state, inlets: action.payload }
    case 'OUTLETS_LOADED':
      return { ...state, outlets: action.payload }
    case 'EQUIPMENTS_LOADED':
      return { ...state, equipment: action.payload }
    case 'HEALTH_STATS_LOADED':
      return { ...state, health_stats: action.payload }
    case 'DISPLAY_LOADED':
      return { ...state, display: action.payload }
    case 'IMAGES_LOADED':
      return { ...state, camera: updateCamera(state.camera, { images: action.payload, imagesStatus: 'ready', imagesError: null }) }
    case 'CAMERA_IMAGES_LOADING':
      return { ...state, camera: updateCamera(state.camera, { imagesStatus: 'loading', imagesError: null }) }
    case 'CAMERA_IMAGES_FAILED':
      return { ...state, camera: updateCamera(state.camera, { imagesStatus: 'error', imagesError: action.payload }) }
    case 'CAMERA_CAPTURE_LOADING':
      return { ...state, camera: updateCamera(state.camera, { captureStatus: 'loading', captureError: null }) }
    case 'CAMERA_CAPTURE_SUCCEEDED':
      return { ...state, camera: updateCamera(state.camera, { captureStatus: 'ready', captureError: null }) }
    case 'CAMERA_CAPTURE_FAILED':
      return { ...state, camera: updateCamera(state.camera, { captureStatus: 'error', captureError: action.payload }) }
    case 'LATEST_IMAGE_LOADED':
      return { ...state, camera: updateCamera(state.camera, { latest: action.payload }) }
    case 'CAMERA_CONFIG_LOADED':
      return { ...state, camera: updateCamera(state.camera, { config: action.payload }) }
    case 'DOSING_PUMPS_LOADED':
      return { ...state, dosers: action.payload }
    case 'JOURNALS_LOADED':
      return { ...state, journals: action.payload }
    case 'JOURNAL_USAGE_LOADED':
      return { ...state, journal_usage: updateByID(state.journal_usage, action.payload.id, action.payload.data) }
    case 'JOURNAL_RECORDED':
    case 'CAMERA_IMAGE_CAPTURED':
    case 'JOURNAL_UPDATED':
    case 'JOURNAL_LOADED':
    case 'CREDS_UPDATED':
    case 'EQUIPMENT_UPDATED':
    case 'RELOADED':
    case 'REBOOTED':
    case 'POWER_OFFED':
    case 'DASHBOARD_UPDATED':
    case 'DISPLAY_SWITCHED':
    case 'BRIGHTNESS_SET':
    case 'DOSING_PUMP_CREATED':
    case 'DOSING_PUMP_DELETED':
    case 'DOSING_PUMP_CALIBRATED':
    case 'ATO_UPDATED':
    case 'ATO_DELETED':
    case 'MACRO_UPDATED':
    case 'MACRO_DELETED':
    case 'DOSING_PUMP_SCHEDULE_UPDATED':
    case 'TIMER_CREATED':
    case 'TIMER_DELETED':
    case 'MACRO_RUN':
    case 'MACRO_REVERT':
    case 'API_FAILURE':
    case 'TELEMETRY_TEST_MESSAGE_SENT':
    case 'DB_IMPORTED':
    case 'UPGRADED':
      return state
    default:
      console.log('Unknown action in redux-reducer:|' + action.type + '|')
      return state
  }
}
