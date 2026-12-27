import { deleteAction, getAction, postAction } from './api'

export const tokensLoaded = (tokens) => {
  return ({
    type: 'TOKENS_LOADED',
    payload: tokens
  })
}

export const fetchTokens = () => {
  return getAction('tokens', tokensLoaded)
}

// The plaintext token comes back only in this response. It goes to
// onCreated, for the component to show once, and never into the store.
export const createToken = (name, onCreated) => {
  return postAction('tokens', { name }, (created) => {
    if (onCreated) onCreated(created)
    return fetchTokens()
  }, { parseJSON: true })
}

export const deleteToken = (id) => {
  return deleteAction(['tokens', id], fetchTokens)
}
