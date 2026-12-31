import React from 'react'
import i18n from 'utils/i18n'
import Button from '../../design-system/ui_kits/reef-pi-app/primitives/Button'

// Catches a render error in one page so the navigation stays usable. The message uses the
// current page chrome (section card, "Oops!" title, one action); the technical details stay
// folded away for a bug report. The boundary clears itself when the page (tab) changes, so
// leaving a broken page needs no reload.
class ErrorBoundary extends React.Component {
  constructor (props) {
    super(props)
    this.state = { error: null, errorInfo: null, currentTab: props.tab }
  }

  static getDerivedStateFromProps (props, state) {
    if (props.tab === state.currentTab) {
      return null
    }
    return {
      ...state,
      error: null,
      errorInfo: null,
      currentTab: props.tab
    }
  }

  componentDidCatch (error, errorInfo) {
    this.setState({
      error,
      errorInfo
    })
  }

  handleReload () {
    window.location.reload()
  }

  render () {
    if (this.state.errorInfo) {
      return (
        <div className='reefpi-core-page reefpi-page-error' role='alert'>
          <section className='reefpi-section-card' aria-labelledby='reefpi-page-error-title'>
            <h2 id='reefpi-page-error-title' className='reefpi-section-title'>
              {i18n.t('error_boundary:title', { defaultValue: 'Oops! This page could not be shown' })}
            </h2>
            <p className='reefpi-page-error__body'>
              {i18n.t('error_boundary:body', { defaultValue: 'The rest of reef-pi keeps running. Reload the page, or open another page from the menu.' })}
            </p>
            <div className='reefpi-page-error__actions'>
              <Button variant='primary' onClick={this.handleReload}>
                {i18n.t('error_boundary:reload', { defaultValue: 'Reload page' })}
              </Button>
            </div>
            <details className='reefpi-page-error__details'>
              <summary>{i18n.t('error_boundary:details', { defaultValue: 'Technical details' })}</summary>
              <pre>
                {this.state.error && this.state.error.toString()}
                {this.state.errorInfo.componentStack}
              </pre>
            </details>
          </section>
        </div>
      )
    }
    // Normally, just render children
    return this.props.children
  }
}

export default ErrorBoundary
