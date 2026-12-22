import { getAction } from './api'

export const infoLoaded = (info, settingsRevision = 0) => {
  return ({
    type: 'INFO_LOADED',
    settingsRevision,
    payload: info
  })
}

export const fetchInfo = () => (dispatch, getState) => {
  const { settingsRevision } = getState()
  return dispatch(getAction('info', info => infoLoaded(info, settingsRevision)))
}
