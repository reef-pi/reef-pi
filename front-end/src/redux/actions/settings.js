import { getAction, postAction } from './api'

export const settingsLoaded = (s) => {
  return ({
    type: 'SETTINGS_LOADED',
    payload: s
  })
}

export const settingsUpdated = settings => {
  return ({
    type: 'SETTINGS_UPDATED',
    payload: settings
  })
}

export const fetchSettings = () => {
  return getAction('settings', settingsLoaded)
}

export const updateSettings = settings => async dispatch => {
  // The shared request helper resolves handled failures without a success action.
  const result = await dispatch(postAction('settings', settings, () => settingsUpdated(settings), { suppressError: true }))
  if (result?.type !== 'SETTINGS_UPDATED') throw new Error()
  return result
}
