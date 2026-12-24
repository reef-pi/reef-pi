import { deleteAction, getAction, postAction, putAction } from './api'

export const macroUpdated = () => {
  return ({
    type: 'MACRO_UPDATED'
  })
}

export const macroRun = () => {
  return ({
    type: 'MACRO_RUN'
  })
}
export const macroRevert = () => {
  return ({
    type: 'MACRO_REVERT'
  })
}

export const macrosLoaded = (s) => {
  return ({
    type: 'MACROS_LOADED',
    payload: s
  })
}

export const fetchMacros = () => {
  return getAction('macros', macrosLoaded)
}

export const macroUsageLoaded = (id) => {
  return (s) => {
    return ({
      type: 'MACRO_USAGE_LOADED',
      payload: { data: s, id }
    })
  }
}

export const fetchMacroUsage = (id) => {
  return getAction(['macros', id, 'usage'], macroUsageLoaded(id))
}

export const createMacro = (a) => {
  return putAction('macros', a, fetchMacros)
}

export const updateMacro = (id, a) => {
  return postAction(['macros', id], a, fetchMacros)
}

export const deleteMacro = (id) => {
  return deleteAction(['macros', id], fetchMacros)
}

// The API acknowledges dispatch immediately. This bounds delivery, not macro execution.
const sendCommand = (id, action, success) => async dispatch => {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 5000)
  try {
    return await dispatch(postAction(['macros', id, action], undefined, success, { signal: controller.signal }))
  } finally {
    clearTimeout(timer)
  }
}

export const runMacro = id => sendCommand(id, 'run', macroRun)
export const revertMacro = id => sendCommand(id, 'revert', macroRevert)
