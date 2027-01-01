import React from 'react'
import { render, screen } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { Provider } from 'react-redux'
import ControlChart from './control_chart'
import EditTemperature from './edit_temperature'
import ReadingsChart from './readings_chart'
import 'isomorphic-fetch'
import * as Alert from '../utils/alert'
import FormActions from '../ui_components/form_actions'

const collectElements = (node, predicate, matches = []) => {
  if (!React.isValidElement(node)) {
    return matches
  }

  if (predicate(node)) {
    matches.push(node)
  }

  React.Children.forEach(node.props.children, child => collectElements(child, predicate, matches))
  return matches
}

const findFirst = (node, predicate) => collectElements(node, predicate)[0]

describe('<EditTemperature />', () => {
  let values = { chart: {} }
  let sensors = ['sensor']
  let equipment = [{ id: '1', name: 'EQ' }]
  let macros = [{ id: '1', name: 'Macro' }]
  let submitForm = jest.fn()

  const renderComponent = (extraProps = {}, valueOverrides = {}) => EditTemperature({
    values: {
      ...values,
      ...valueOverrides
    },
    errors: {},
    touched: {},
    sensors,
    equipment,
    macros,
    analogInputs: [],
    submitForm,
    handleBlur: jest.fn(),
    handleChange: jest.fn(),
    readOnly: false,
    showChart: true,
    dirty: true,
    isValid: true,
    ...extraProps
  })

  beforeEach(() => {
    jest.spyOn(Alert, 'showError')
    jest.spyOn(Alert, 'showUpdateSuccessful')
    submitForm = jest.fn()

    values = {
      id: '1',
      name: 'tc1',
      enable: true,
      one_shot: false,
      sensor: 'sensor',
      analog_input: '',
      fahrenheit: true,
      period: 60,
      min: 72,
      max: 78,
      heater: '',
      cooler: '',
      alerts: false,
      control: 'macro',
      chart: { color: '#000' }
    }
  })

  afterEach(() => {
    jest.clearAllMocks()
  })

  it('groups configuration into the three controller sections', () => {
    const markup = renderToStaticMarkup(renderComponent({ showChart: false }))

    expect(markup).toContain('Sensor &amp; sampling')
    expect(markup).toContain('Visualization &amp; alerts')
    expect(markup).toContain('Control &amp; safety')
  })

  it('offers a cancel action outside read-only mode', () => {
    const onCancel = jest.fn()
    const element = renderComponent({ onCancel })
    const actions = findFirst(element, child => child.type === FormActions)

    expect(actions.props.onCancel).toBe(onCancel)
    expect(actions.props.cancelTestId).toBe('temperature-cancel')
  })

  it('should not show charts when showChart is false', () => {
    const element = renderComponent({ showChart: false })

    expect(collectElements(element, child => child.type === ReadingsChart)).toHaveLength(0)
    expect(collectElements(element, child => child.type === ControlChart)).toHaveLength(0)
  })

  it('should show reading charts when showChart is true but hide control chart', () => {
    const element = renderComponent()

    expect(collectElements(element, child => child.type === ReadingsChart)).toHaveLength(1)
    expect(collectElements(element, child => child.type === ControlChart)).toHaveLength(0)
  })

  it('should show both charts when heater or chiller is used', () => {
    const element = renderComponent({}, { heater: '2', cooler: '4' })

    expect(collectElements(element, child => child.type === ReadingsChart)).toHaveLength(1)
    expect(collectElements(element, child => child.type === ControlChart)).toHaveLength(1)
  })

  it('submits successfully when the form is valid', () => {
    const element = renderComponent()
    const form = findFirst(element, child => child.type === 'form')

    form.props.onSubmit({ preventDefault: jest.fn() })

    expect(submitForm).toHaveBeenCalled()
    expect(Alert.showError).not.toHaveBeenCalled()
    expect(Alert.showUpdateSuccessful).toHaveBeenCalled()
  })

  it('shows alert when the form is invalid', () => {
    const element = renderComponent({ isValid: false }, { name: '', fahrenheit: false })
    const form = findFirst(element, child => child.type === 'form')

    form.props.onSubmit({ preventDefault: jest.fn() })

    expect(submitForm).toHaveBeenCalled()
    expect(Alert.showError).toHaveBeenCalled()
  })

  it('disables control inputs when controlling nothing', () => {
    const element = renderComponent({ isValid: false }, { control: '' })
    // The Select primitive is a React component (forwardRef); match by name prop alone
    const heaterField = findFirst(
      element,
      child => child.props.name === 'heater'
    )

    expect(heaterField.props.disabled).toBe(true)
  })

  it('enables control inputs when controlling equipment', () => {
    const element = renderComponent({ isValid: false }, { control: 'equipment' })
    // The Select primitive is a React component (forwardRef); match by name prop alone
    const heaterField = findFirst(
      element,
      child => child.props.name === 'heater'
    )

    expect(heaterField.props.disabled).toBe(false)
  })

  it('shows validation messages for touched invalid fields instead of crashing', () => {
    const errors = { name: 'Name is required' }
    const touched = { name: true }
    let element
    expect(() => { element = renderComponent({ errors, touched }) }).not.toThrow()
    const store = { getState: () => ({ tcs: [], tc_usage: {}, tc_readings: {}, phprobes: [], ph_readings: {} }), subscribe: () => () => {}, dispatch: jest.fn() }
    render(<Provider store={store}>{element}</Provider>)
    expect(screen.getByText('Name is required')).toBeTruthy()
  })
})
