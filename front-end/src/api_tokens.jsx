import React from 'react'
import { connect } from 'react-redux'
import { createToken, deleteToken, fetchTokens } from 'redux/actions/tokens'
import { confirm } from 'utils/confirm'
import i18n from 'utils/i18n'
import Button from '../design-system/ui_kits/reef-pi-app/primitives/Button'
import { Field as FormField, Input } from '../design-system/ui_kits/reef-pi-app/primitives/Form'
import { List, ListItem } from '../design-system/ui_kits/reef-pi-app/primitives/List'

export const MAX_TOKEN_NAME_LENGTH = 64
// The API refuses control characters in names, since names are logged.
const hasControlCharacter = (name) => [...name].some(c => {
  const code = c.codePointAt(0)
  return code < 0x20 || (code >= 0x7f && code <= 0x9f)
})

const sectionStyle = { marginTop: 'var(--reefpi-space-lg)' }
const mutedStyle = { color: 'var(--reefpi-color-text-muted)', fontSize: 'var(--reefpi-font-size-caption)' }
const createRowStyle = { display: 'flex', alignItems: 'flex-end', gap: 'var(--reefpi-space-sm)', flexWrap: 'wrap' }
const createdStyle = {
  background: 'var(--reefpi-color-warn-bg)',
  border: '1px solid var(--reefpi-color-border)',
  borderRadius: 'var(--reefpi-radius-md)',
  padding: 'var(--reefpi-space-md)',
  margin: 'var(--reefpi-space-sm) 0'
}
const tokenInputStyle = { fontFamily: 'var(--reefpi-font-mono)', flex: '1 1 16rem' }

const formatDate = (value) => new Date(value).toLocaleString()

export class apiTokens extends React.Component {
  constructor (props) {
    super(props)
    this.state = {
      name: '',
      nameError: false,
      created: null,
      copied: false
    }
    this.tokenInput = React.createRef()
    this.handleNameChange = this.handleNameChange.bind(this)
    this.handleCreate = this.handleCreate.bind(this)
    this.handleCreated = this.handleCreated.bind(this)
    this.handleCopy = this.handleCopy.bind(this)
    this.handleDone = this.handleDone.bind(this)
    this.handleRevoke = this.handleRevoke.bind(this)
  }

  componentDidMount () {
    this.props.fetchTokens()
  }

  handleNameChange (e) {
    this.setState({ name: e.target.value })
  }

  handleCreate () {
    const name = this.state.name.trim()
    if (!name || name.length > MAX_TOKEN_NAME_LENGTH || hasControlCharacter(name)) {
      this.setState({ nameError: true })
      return
    }
    this.setState({ nameError: false })
    this.props.createToken(name, this.handleCreated)
  }

  handleCreated (created) {
    this.setState({ created, copied: false, name: '' })
  }

  handleCopy () {
    const token = this.state.created && this.state.created.token
    if (!token) return Promise.resolve()
    const markCopied = () => this.setState({ copied: true })
    // The clipboard API exists only on HTTPS or localhost; reef-pi is often
    // served over plain HTTP on the LAN, so fall back to selecting the text.
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(token).then(markCopied, () => this.copyBySelection(markCopied))
    }
    this.copyBySelection(markCopied)
    return Promise.resolve()
  }

  copyBySelection (onCopied) {
    const input = this.tokenInput.current
    if (!input) return
    input.focus()
    input.select()
    if (typeof document.execCommand === 'function' && document.execCommand('copy')) {
      onCopied()
    }
  }

  handleDone () {
    this.setState({ created: null, copied: false })
  }

  handleRevoke (token) {
    const description = (
      <p>{i18n.t('configuration:authentication:tokens_revoke_warn', { name: token.name })}</p>
    )
    return confirm(
      i18n.t('configuration:authentication:tokens_revoke_title', { name: token.name }),
      { description, destructive: true, confirmLabel: i18n.t('configuration:authentication:tokens_revoke') }
    ).then(
      () => this.props.deleteToken(token.id),
      () => {}
    )
  }

  renderCreated () {
    const { created, copied } = this.state
    if (!created) return null
    return (
      <div className='reefpi-api-token-created' role='status' style={createdStyle}>
        <b>{i18n.t('configuration:authentication:tokens_created_title', { name: created.name })}</b>
        <p style={{ margin: 'var(--reefpi-space-xs) 0' }}>
          {i18n.t('configuration:authentication:tokens_created_warn')}
        </p>
        <div style={createRowStyle}>
          <Input
            ref={this.tokenInput}
            id='reef-pi-api-token-value'
            aria-label={i18n.t('configuration:authentication:tokens_value')}
            readOnly
            value={created.token}
            style={tokenInputStyle}
            onFocus={e => e.target.select()}
          />
          <Button variant='secondary' onClick={this.handleCopy}>
            {copied ? i18n.t('configuration:authentication:tokens_copied') : i18n.t('configuration:authentication:tokens_copy')}
          </Button>
          <Button variant='primary' onClick={this.handleDone}>
            {i18n.t('configuration:authentication:tokens_done')}
          </Button>
        </div>
      </div>
    )
  }

  renderToken (token) {
    const lastUsed = token.last_used_at
      ? i18n.t('configuration:authentication:tokens_last_used', { date: formatDate(token.last_used_at) })
      : i18n.t('configuration:authentication:tokens_never_used')
    return (
      <ListItem
        key={token.id}
        action={
          <Button variant='danger' onClick={() => this.handleRevoke(token)}>
            {i18n.t('configuration:authentication:tokens_revoke')}
          </Button>
        }
      >
        <div><b>{token.name}</b></div>
        <div style={mutedStyle}>
          {i18n.t('configuration:authentication:tokens_created_at', { date: formatDate(token.created_at) })}
          {' · '}
          {lastUsed}
        </div>
      </ListItem>
    )
  }

  render () {
    const tokens = this.props.tokens || []
    return (
      <div className='reefpi-api-tokens' style={sectionStyle}>
        <div style={{ marginBottom: 'var(--reefpi-space-xs)' }}>
          <label>
            <b>{i18n.t('configuration:authentication:tokens')}</b>
          </label>
        </div>
        <p style={mutedStyle}>{i18n.t('configuration:authentication:tokens_help')}</p>
        <div style={createRowStyle}>
          <div style={{ flex: '1 1 16rem' }}>
            <FormField
              label={i18n.t('configuration:authentication:tokens_name')}
              error={this.state.nameError ? i18n.t('configuration:authentication:tokens_error_name') : undefined}
            >
              <Input
                type='text'
                id='reef-pi-api-token-name'
                value={this.state.name}
                maxLength={MAX_TOKEN_NAME_LENGTH}
                onChange={this.handleNameChange}
                invalid={this.state.nameError}
              />
            </FormField>
          </div>
          <div style={{ marginBottom: 'var(--reefpi-space-sm)' }}>
            <Button variant='primary' onClick={this.handleCreate}>
              {i18n.t('configuration:authentication:tokens_create')}
            </Button>
          </div>
        </div>
        {this.renderCreated()}
        <List empty={i18n.t('configuration:authentication:tokens_empty')}>
          {tokens.map(token => this.renderToken(token))}
        </List>
      </div>
    )
  }
}

const mapStateToProps = state => {
  return { tokens: state.tokens }
}

const mapDispatchToProps = dispatch => {
  return {
    fetchTokens: () => dispatch(fetchTokens()),
    createToken: (name, onCreated) => dispatch(createToken(name, onCreated)),
    deleteToken: id => dispatch(deleteToken(id))
  }
}

const APITokens = connect(mapStateToProps, mapDispatchToProps)(apiTokens)
export default APITokens
