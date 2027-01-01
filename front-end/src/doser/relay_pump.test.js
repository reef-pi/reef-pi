import React, { act } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createRoot } from 'react-dom/client'
import 'isomorphic-fetch'
import { Formik } from 'formik'
import EditDoser from './edit_doser'
import DoserSchema from './doser_schema'
import DoserSummary from './doser_summary'
import CalibrationModal from './calibration_modal'
import { RawDoser } from './main'
import { mapDoserPropsToValues } from './doser_form'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const outlets = [{ id: 'o1', name: 'Ferts relay' }, { id: 'o2', name: 'Spare' }]

const relayValues = (extra = {}) => ({
  ...mapDoserPropsToValues({}),
  name: 'Ferts',
  type: 'relay',
  outlet: 'o1',
  duration: 10,
  ...extra
})

const relayPump = (regiment = {}) => ({
  id: '1',
  name: 'Ferts',
  type: 'relay',
  outlet: 'o1',
  jack: '',
  pin: 0,
  regiment: {
    enable: true,
    continuous: false,
    duration: 10,
    speed: 100,
    soft_start: 0,
    volume: 0,
    volume_per_second: 0,
    schedule: { month: '*', week: '*', day: '*', hour: '11', minute: '0', second: '0' },
    ...regiment
  }
})

const withFormik = (values, form) => (
  <Formik initialValues={values} onSubmit={jest.fn()}>{() => form}</Formik>
)

const editForm = (values, overrides = {}) => renderToStaticMarkup(withFormik(values,
  <EditDoser
    values={values}
    errors={{}}
    touched={{}}
    jacks={[]}
    outlets={outlets}
    handleBlur={jest.fn()}
    handleChange={jest.fn()}
    setFieldValue={jest.fn()}
    submitForm={jest.fn()}
    {...overrides}
  />
))

describe('relay dosing pump', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it('offers Relay as a pump type', () => {
    expect(editForm(relayValues())).toMatch(/<option value="relay"[^>]*>Relay<\/option>/)
  })

  it('asks for an outlet and a duration, not a jack, speed, soft start or continuous run', () => {
    const out = editForm(relayValues())
    expect(out).toContain('data-testid="smoke-doser-outlet"')
    expect(out).toContain('Ferts relay')
    expect(out).toContain('name="duration"')
    expect(out).not.toContain('name="jack"')
    expect(out).not.toContain('name="speed"')
    expect(out).not.toContain('name="soft_start"')
    expect(out).not.toContain('name="continuous"')
    // The schedule is still asked for.
    expect(out).toContain('name="hour"')
  })

  it('asks for a volume once the pump is calibrated', () => {
    const out = editForm(relayValues({ volume_per_second: 0.5, volume: 5 }))
    expect(out).toContain('name="volume"')
    expect(out).toContain('0.500 mL/s')
  })

  it('clears continuous and soft start when the type changes to Relay', () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const setFieldValue = jest.fn()
    const handleChange = jest.fn()
    const values = { ...mapDoserPropsToValues({}), continuous: true, soft_start: 3 }
    act(() => root.render(withFormik(values,
      <EditDoser
        values={values}
        errors={{}}
        touched={{}}
        jacks={[]}
        outlets={outlets}
        handleBlur={jest.fn()}
        handleChange={handleChange}
        setFieldValue={setFieldValue}
        submitForm={jest.fn()}
      />
    )))
    const select = container.querySelector('[data-testid="smoke-doser-type"]')
    act(() => {
      select.value = 'relay'
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(setFieldValue).toHaveBeenCalledWith('continuous', false, false)
    expect(setFieldValue).toHaveBeenCalledWith('soft_start', 0, false)
    expect(handleChange).toHaveBeenCalled()
    act(() => root.unmount())
  })

  it('requires an outlet, and does not check the speed it does not use', async () => {
    await expect(DoserSchema.isValid(relayValues({ speed: 0 }))).resolves.toBe(true)
    await expect(DoserSchema.isValid(relayValues({ outlet: '' }))).resolves.toBe(false)
    // Other pump types still need no outlet.
    await expect(DoserSchema.isValid({ ...relayValues({ outlet: '' }), type: 'dcpump', speed: 100 })).resolves.toBe(true)
  })

  it('sends the outlet only for a relay pump', () => {
    const component = new RawDoser({ dosers: [], jacks: [], outlets })
    expect(component.valuesToDoser(relayValues())).toMatchObject({ type: 'relay', outlet: 'o1' })
    expect(component.valuesToDoser({ ...relayValues(), type: 'dcpump' }).outlet).toBe('')
  })

  it('maps a saved relay pump into the form', () => {
    expect(mapDoserPropsToValues({ doser: relayPump() })).toMatchObject({ type: 'relay', outlet: 'o1', duration: 10 })
  })

  it('summarises the relay pump by its outlet, without speed or soft start', () => {
    const out = renderToStaticMarkup(<DoserSummary doser={relayPump()} jacks={[]} outlets={outlets} />)
    expect(out).toContain('Relay')
    expect(out).toContain('Ferts relay')
    expect(out).toContain('10 s')
    expect(out).not.toContain('Speed')
    expect(out).not.toContain('Soft Start')
    expect(out).not.toContain(' · pin ')
  })

  it('calibrates with a duration only', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const calibrateDoser = jest.fn().mockResolvedValue({ type: 'DOSING_PUMP_CALIBRATED' })
    const saveCalibration = jest.fn().mockResolvedValue({ type: 'DOSING_PUMP_CALIBRATION_SAVED' })
    act(() => root.render(
      <CalibrationModal doser={relayPump({ enable: false, duration: 20 })} calibrateDoser={calibrateDoser} saveCalibration={saveCalibration} onClose={jest.fn()} />
    ))
    const q = selector => document.querySelector('[role="dialog"]').querySelector(selector)
    expect(q('input[name="speed"]')).toBeNull()
    expect(q('.doser-calibration__action-hint').textContent).toBe('Runs for 20 s')
    await act(async () => { q('[data-testid="doser-calibration-run"]').click() })
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })
    expect(calibrateDoser).toHaveBeenCalledWith('1', { duration: 20 })
    expect(q('[data-calibration-step="measure"]').textContent).toContain('Dispensed in 20 s')
    act(() => root.unmount())
  })
})
