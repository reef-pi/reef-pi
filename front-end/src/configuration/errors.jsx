import React from 'react'
import { fetchErrors, deleteError, deleteErrors } from 'redux/actions/errors'
import { connect } from 'react-redux'
import i18n from 'utils/i18n'
import { confirm } from 'utils/confirm'
import Button from '../../design-system/ui_kits/reef-pi-app/primitives/Button'
import EmptyState from '../../design-system/ui_kits/reef-pi-app/shell/EmptyState'

const errorModules = [
  [/^alert:/i, 'Alert'],
  [/^ato(?:-|:|$)/i, 'ATO'],
  [/^(?:tc|temperature)(?:-|:|$)/i, 'Temperature'],
  [/^ph(?:-|:|$)/i, 'pH'],
  [/^camera(?:-|:|$)/i, 'Camera'],
  [/^telemetry(?:-|:|$)/i, 'Telemetry'],
  [/^(?:driver|device-manager)(?:-|:|$)/i, 'Drivers'],
  [/^health(?:-|:|$)/i, 'Health']
]

export const errorModuleLabel = id => {
  if (typeof id !== 'string' || !id.trim()) {
    return i18n.t('configuration:errors:unknown_source', { defaultValue: 'Unknown source' })
  }
  const known = errorModules.find(([pattern]) => pattern.test(id))
  if (known) return known[1]
  const source = id.trim().replace(/[-_:]+/g, ' ')
  return source.charAt(0).toUpperCase() + source.slice(1).toLowerCase()
}

class errors extends React.Component {
  constructor (props) {
    super(props)
    this.state = {
      deletingId: null,
      clearState: 'idle',
      clearMessage: ''
    }
    this.unmounted = false
    this.handleClear = this.handleClear.bind(this)
    this.handleDelete = this.handleDelete.bind(this)
  }

  componentDidMount () {
    this.props.fetch()
  }

  componentWillUnmount () {
    this.unmounted = true
  }

  handleClear () {
    if (this.state.clearState === 'pending') return Promise.resolve()
    return confirm(
      i18n.t('configuration:errors:clear_title', { defaultValue: 'Clear all errors?' }),
      {
        description: i18n.t('configuration:errors:clear_description', { defaultValue: 'This removes every recorded error from the controller.' }),
        confirmLabel: i18n.t('configuration:errors:clear_all', { defaultValue: 'Clear all' }),
        destructive: true
      }
    ).then(
      () => this.clearAll(),
      () => undefined
    )
  }

  clearAll () {
    const pendingMessage = i18n.t('configuration:errors:clearing', { defaultValue: 'Clearing errors…' })
    this.setState({ clearState: 'pending', clearMessage: pendingMessage })
    let request
    try {
      request = this.props.clear()
    } catch (_) {
      if (!this.unmounted) {
        this.setState({
          clearState: 'error',
          clearMessage: i18n.t('configuration:errors:clear_failed', { defaultValue: 'Could not clear errors' })
        })
      }
      return Promise.resolve()
    }
    return Promise.resolve(request).then(
      result => {
        if (this.unmounted) return result
        this.setState(result
          ? {
              clearState: 'success',
              clearMessage: i18n.t('configuration:errors:cleared', { defaultValue: 'Errors cleared' })
            }
          : {
              clearState: 'error',
              clearMessage: i18n.t('configuration:errors:clear_failed', { defaultValue: 'Could not clear errors' })
            })
        return result
      },
      () => {
        if (!this.unmounted) {
          this.setState({
            clearState: 'error',
            clearMessage: i18n.t('configuration:errors:clear_failed', { defaultValue: 'Could not clear errors' })
          })
        }
      }
    )
  }

  handleDelete (id) {
    if (this.state.deletingId !== null) return Promise.resolve()
    this.setState({ deletingId: id })
    let request
    try {
      request = this.props.delete(id)
    } catch (_) {
      request = undefined
    }
    return Promise.resolve(request).then(() => {
      if (!this.unmounted) this.setState({ deletingId: null })
    })
  }

  render () {
    const errorItems = Array.isArray(this.props.errors) ? this.props.errors : []
    const items = errorItems.map((el, index) => {
      const isAlert = el.id && el.id.startsWith('alert:')
      const module = errorModuleLabel(el.id)
      const deleting = this.state.deletingId === el.id
      const dismissLabel = i18n.t('configuration:errors:dismiss', {
        defaultValue: 'Dismiss {{module}} error',
        module
      })
      return (
        <li className='reefpi-error-row' key={'error-' + (el.id || index)}>
          <time className='reefpi-error-row__time' data-label={i18n.t('configuration:errors:time', { defaultValue: 'Time' })}>
            {el.time || '—'}
          </time>
          <div className='reefpi-error-row__module' data-label={i18n.t('configuration:errors:module', { defaultValue: 'Module' })}>
            {module}
          </div>
          <div className='reefpi-error-row__message' data-label={i18n.t('configuration:errors:message', { defaultValue: 'Message' })}>
            {isAlert && <span className='reefpi-error-badge reefpi-error-badge--alert'>{i18n.t('configuration:errors:alert')}</span>}
            <span>{el.message || '—'}</span>
            {el.count > 1 && <span className='reefpi-error-badge reefpi-error-badge--count'>{el.count}x</span>}
          </div>
          <Button
            className='reefpi-error-row__dismiss'
            variant='secondary'
            aria-label={dismissLabel}
            disabled={deleting}
            onClick={() => this.handleDelete(el.id)}
          >
            {deleting
              ? i18n.t('configuration:errors:dismissing', { defaultValue: 'Dismissing…' })
              : i18n.t('configuration:errors:dismiss_action', { defaultValue: 'Dismiss' })}
          </Button>
        </li>
      )
    })
    const title = i18n.t('configuration:errors:title', { defaultValue: 'Errors' })
    return (
      <div className='reefpi-core-page'>
        <section className='reefpi-section-card' aria-labelledby='configuration-errors-title'>
          <div className='reefpi-page-toolbar'>
            <div className='reefpi-error-heading'>
              <h2 id='configuration-errors-title' className='reefpi-section-title'>{title}</h2>
              {errorItems.length > 0 && (
                <p>{i18n.t('configuration:errors:count', { defaultValue: '{{count}} errors recorded', count: errorItems.length })}</p>
              )}
            </div>
            {errorItems.length > 0 && (
              <Button
                variant='danger'
                disabled={this.state.clearState === 'pending'}
                onClick={this.handleClear}
              >
                {i18n.t('configuration:errors:clear_all', { defaultValue: 'Clear all' })}
              </Button>
            )}
          </div>
          {errorItems.length === 0
            ? (
              <EmptyState
                title={i18n.t('configuration:errors:empty_title', { defaultValue: 'No errors recorded' })}
                body={i18n.t('configuration:errors:empty_body', { defaultValue: 'Controller errors will appear here when they occur.' })}
              />
              )
            : (
              <div className='reefpi-error-list-wrap'>
                <div className='reefpi-error-list__header' aria-hidden='true'>
                  <span>{i18n.t('configuration:errors:time', { defaultValue: 'Time' })}</span>
                  <span>{i18n.t('configuration:errors:module', { defaultValue: 'Module' })}</span>
                  <span>{i18n.t('configuration:errors:message', { defaultValue: 'Message' })}</span>
                  <span />
                </div>
                <ul className='reefpi-error-list' aria-label={i18n.t('configuration:errors:history', { defaultValue: 'Error history' })}>
                  {items}
                </ul>
              </div>
              )}
          {this.state.clearMessage && (
            <p className={`reefpi-request-status reefpi-request-status--${this.state.clearState}`} role='status' aria-live='polite' aria-atomic='true'>
              {this.state.clearMessage}
            </p>
          )}
        </section>
      </div>
    )
  }
}

const mapStateToProps = state => {
  return {
    errors: state.errors
  }
}

const mapDispatchToProps = dispatch => {
  return {
    delete: id => dispatch(deleteError(id)),
    clear: () => dispatch(deleteErrors()),
    fetch: () => dispatch(fetchErrors())
  }
}

const Errors = connect(
  mapStateToProps,
  mapDispatchToProps
)(errors)
export { errors as RawErrors }
export default Errors
