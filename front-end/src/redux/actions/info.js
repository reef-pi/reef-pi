import { getAction } from './api'

export const infoLoaded = (info) => {
  return ({
    type: 'INFO_LOADED',
    payload: info
  })
}

export const fetchInfo = () => {
  return (getAction('info', infoLoaded))
}
