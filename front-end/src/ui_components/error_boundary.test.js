import { renderToStaticMarkup } from 'react-dom/server'
import ErrorBoundary from './error_boundary'
import { mountClassComponent } from '../../test/class_component'

describe('ErrorBoundary', () => {
  it('renders children when there is no error', () => {
    const instance = mountClassComponent(ErrorBoundary, { children: 'Child' })
    expect(instance.render()).toBe('Child')
  })

  it('renders the page error card in the current design after componentDidCatch', () => {
    const instance = mountClassComponent(ErrorBoundary, { children: 'Child' })
    instance.componentDidCatch(new Error('boom'), { componentStack: 'stackTrace' })
    const html = renderToStaticMarkup(instance.render())

    expect(html).toContain('reefpi-section-card')
    expect(html).toContain('role="alert"')
    expect(html).toContain('Oops! This page could not be shown')
    expect(html).toContain('Reload page')
    expect(html).toContain('<details class="reefpi-page-error__details">')
    expect(html).toContain('Error: boom')
    expect(html).toContain('stackTrace')
    expect(html).not.toContain('Something went wrong.')
  })

  it('resets state when the tab prop changes', () => {
    const instance = mountClassComponent(ErrorBoundary, { tab: 'tab1', children: 'Child' })
    instance.componentDidCatch(new Error('error'), { componentStack: 'stackTrace' })
    const previousState = instance.state

    const nextState = ErrorBoundary.getDerivedStateFromProps({ tab: 'tab2' }, instance.state)
    instance.state = nextState

    expect(previousState.error).toEqual(new Error('error'))
    expect(previousState.errorInfo).toEqual({ componentStack: 'stackTrace' })
    expect(nextState).not.toBe(previousState)
    expect(instance.state.error).toBeNull()
    expect(instance.state.errorInfo).toBeNull()
    expect(instance.render()).toBe('Child')
  })
})
