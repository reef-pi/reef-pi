import React from 'react'
import { CalibrationForm, mapCalibrationPropsToValues, submitCalibrationForm } from './calibration_modal'
import 'isomorphic-fetch'

describe('Temperature CalibrationModal', () => {
  beforeEach(() => {
    jest.useFakeTimers()
  })

  afterEach(() => {
    jest.useRealTimers()
    jest.clearAllMocks()
  })

  const makeProps = (overrides = {}) => ({
    probe: { id: '1', name: 'Water Temp' },
    readProbe: jest.fn(),
    currentReading: { 1: 25.5 },
    cancel: jest.fn(),
    handleSubmit: jest.fn(),
    errors: {},
    touched: {},
    ...overrides
  })

  it('<CalibrationForm /> renders', () => {
    const wrapper = new CalibrationForm(makeProps())
    expect(React.isValidElement(wrapper.render())).toBe(true)
    wrapper.componentWillUnmount()
  })

  it('componentDidMount polls readProbe every 500ms', () => {
    const readProbe = jest.fn()
    const wrapper = new CalibrationForm(makeProps({ readProbe }))
    wrapper.componentDidMount()
    jest.advanceTimersByTime(500)
    expect(readProbe).toHaveBeenCalledWith('1')
    wrapper.componentWillUnmount()
  })

  it('waits for a successful reading and never overlaps slow conversions', async () => {
    let complete
    const readProbe = jest.fn().mockReturnValueOnce(new Promise(resolve => { complete = resolve }))
    const form = new CalibrationForm(makeProps({ readProbe }))
    form.setState = update => { form.state = { ...form.state, ...update } }
    form.componentDidMount()
    const submit = () => form.render().props.children.props.onSubmit({ preventDefault: jest.fn() })
    jest.advanceTimersByTime(2000)
    expect(readProbe).toHaveBeenCalledTimes(1)
    submit()
    expect(form.props.handleSubmit).not.toHaveBeenCalled()
    complete({ payload: { reading: 25.5 } })
    await Promise.resolve()
    submit()
    expect(form.props.handleSubmit).toHaveBeenCalledTimes(1)
    jest.advanceTimersByTime(500)
    await Promise.resolve()
    submit()
    expect(form.props.handleSubmit).toHaveBeenCalledTimes(1)
    form.componentWillUnmount()
  })

  it('componentWillUnmount clears interval', () => {
    const readProbe = jest.fn()
    const wrapper = new CalibrationForm(makeProps({ readProbe }))
    wrapper.componentDidMount()
    wrapper.componentWillUnmount()
    jest.advanceTimersByTime(1000)
    expect(readProbe).not.toHaveBeenCalled()
  })

  it('handleCancel calls props.cancel', () => {
    const cancel = jest.fn()
    const wrapper = new CalibrationForm(makeProps({ cancel }))
    wrapper.handleCancel()
    expect(cancel).toHaveBeenCalled()
    wrapper.componentWillUnmount()
  })

  it('mapCalibrationPropsToValues uses defaultValue when provided', () => {
    const values = mapCalibrationPropsToValues({ probe: { id: '1' }, defaultValue: 26.0, currentReading: { 1: 25.5 } })
    expect(values.value).toBe(26.0)
  })

  it('mapCalibrationPropsToValues starts empty instead of with the list\'s older reading (#3622)', () => {
    const values = mapCalibrationPropsToValues({ probe: { id: '1' }, currentReading: { 1: 25.5 } })
    expect(values.value).toBe('')
  })

  it('says "Reading…" until the first fresh reading, then fills an untouched empty field with it (#3622)', async () => {
    let complete
    const setFieldValue = jest.fn()
    const readProbe = jest.fn().mockReturnValueOnce(new Promise(resolve => { complete = resolve }))
    const form = new CalibrationForm(makeProps({ readProbe, setFieldValue, values: { value: '' }, currentReading: { 1: 25.75 } }))
    form.setState = update => { form.state = { ...form.state, ...update } }
    const reading = () => form.render().props.children.props.children[0].props.children[1].props.children[1].props.children
    form.componentDidMount()
    expect(reading()).toBe('Reading…')
    jest.advanceTimersByTime(500)
    complete({ payload: { reading: 25.75 } })
    await Promise.resolve()
    expect(reading()).toBe('25.75 °C')
    expect(setFieldValue).toHaveBeenCalledWith('value', 25.75)
    form.componentWillUnmount()
  })

  it('keeps what the user typed, and says when the sensor gave no reading (#3622)', async () => {
    const setFieldValue = jest.fn()
    const readProbe = jest.fn()
      .mockResolvedValueOnce({ payload: {} })
      .mockResolvedValueOnce({ payload: { reading: 25.5 } })
    const form = new CalibrationForm(makeProps({ readProbe, setFieldValue, values: { value: '26' }, touched: { value: true } }))
    form.setState = update => { form.state = { ...form.state, ...update } }
    const reading = () => form.render().props.children.props.children[0].props.children[1].props.children[1].props.children
    form.componentDidMount()
    jest.advanceTimersByTime(500)
    await Promise.resolve(); await Promise.resolve()
    expect(reading()).toBe('No reading. Check the sensor.')
    jest.advanceTimersByTime(500)
    await Promise.resolve(); await Promise.resolve()
    expect(reading()).toBe('25.5 °C')
    expect(setFieldValue).not.toHaveBeenCalled()
    form.componentWillUnmount()
  })

  it('submitCalibrationForm calls onSubmit with parsed float', () => {
    const onSubmit = jest.fn()
    const probe = { id: '1', name: 'Water Temp' }
    submitCalibrationForm({ value: '26.7' }, { probe, onSubmit })
    expect(onSubmit).toHaveBeenCalledWith(probe, 26.7)
  })
})
