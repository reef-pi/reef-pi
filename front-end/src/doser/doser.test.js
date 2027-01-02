import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import Main, { RawDoser, CalibrateAction } from './main'
import 'isomorphic-fetch'
import DoserSummary from './doser_summary'
import DoserSchema from './doser_schema'
import DoserForm, { mapDoserPropsToValues, submitDoserForm } from './doser_form'

jest.mock('utils/confirm', () => ({
  confirm: jest.fn(() => Promise.resolve(true))
}))

describe('Doser ui', () => {
  it('<Main /> toggles and maps payloads', () => {
    const component = new RawDoser({
      dosers: [{ id: 1, name: 'doser', regiment: { enable: false, schedule: {} } }],
      jacks: [],
      outlets: [],
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      calibrateDoser: jest.fn(),
      saveCalibration: jest.fn()
    })
    component.setState = jest.fn(update => {
      component.state = { ...component.state, ...update }
    })

    expect(Main).toBeDefined()
    expect(component.state.addDoser).toBe(false)
    component.handleToggleAddDoserDiv()
    expect(component.state.addDoser).toBe(true)

    expect(component.valuesToDoser({
      name: 'name',
      jack: '1',
      pin: '2',
      stepper: { step: 10 },
      type: 'stepper',
      volume: '3.5',
      volume_per_second: '1.5',
      enable: true,
      duration: '10',
      speed: '20',
      month: '*',
      week: '*',
      day: '*',
      hour: '17',
      minute: '0',
      second: '0'
    })).toEqual({
      name: 'name',
      jack: '1',
      pin: 2,
      outlet: '',
      stepper: { step: 10 },
      type: 'stepper',
      regiment: {
        volume: 3.5,
        volume_per_second: 1.5,
        enable: true,
        duration: 10,
        speed: 20,
        schedule: {
          month: '*',
          week: '*',
          day: '*',
          hour: '17',
          minute: '0',
          second: '0'
        }
      }
    })
  })

  it('<DoserForm/> maps defaults and submits', () => {
    const onSubmit = jest.fn()

    expect(mapDoserPropsToValues({})).toEqual({
      id: '',
      name: '',
      jack: '',
      outlet: '',
      pin: '',
      enable: true,
      continuous: false,
      soft_start: 0,
      duration: 0,
      volume: 0,
      speed: 100,
      volume_per_second: 0,
      month: '*',
      week: '*',
      day: '*',
      hour: '0',
      minute: '0',
      second: '0',
      type: 'dcpump',
      stepper: {}
    })

    submitDoserForm({ id: '1' }, { onSubmit })
    expect(onSubmit).toHaveBeenCalledWith({ id: '1' })
    expect(DoserForm).toBeDefined()
  })

  it('<DoserForm /> maps edit values', () => {
    const doser = {
      name: 'name',
      regiment: {
        enable: true,
        schedule: {
          day: '*',
          hour: '17',
          minute: '0',
          second: '0'
        }
      }
    }

    expect(mapDoserPropsToValues({ doser })).toMatchObject({
      name: 'name',
      enable: true,
      day: '*',
      hour: '17',
      minute: '0',
      second: '0'
    })
  })

  it('<DoserForm /> maps complete edit values', () => {
    const doser = {
      id: '2',
      name: 'alk doser',
      jack: 'jack-1',
      pin: 0,
      type: 'stepper',
      stepper: { steps_per_ml: 20 },
      regiment: {
        enable: false,
        continuous: true,
        soft_start: 2,
        duration: 30,
        volume: 15,
        speed: 80,
        volume_per_second: 0.5,
        schedule: {
          month: '1',
          week: '2',
          day: '3',
          hour: '4',
          minute: '5',
          second: '6'
        }
      }
    }

    expect(mapDoserPropsToValues({ doser })).toEqual({
      id: '2',
      name: 'alk doser',
      jack: 'jack-1',
      outlet: '',
      pin: 0,
      enable: false,
      continuous: true,
      soft_start: 2,
      duration: 30,
      volume: 15,
      speed: 80,
      volume_per_second: 0.5,
      month: '1',
      week: '2',
      day: '3',
      hour: '4',
      minute: '5',
      second: '6',
      type: 'stepper',
      stepper: { steps_per_ml: 20 }
    })
  })

  it('<DoserForm /> maps a doser saved without a type as the DC pump it runs as', () => {
    expect(mapDoserPropsToValues({ doser: { name: 'legacy', regiment: { speed: 0, schedule: {} } } })).toMatchObject({
      type: 'dcpump',
      speed: 0
    })
  })

  it('<DoserForm /> accepts the default Type and Speed of a new doser', () => {
    const values = { ...mapDoserPropsToValues({}), name: 'alk', duration: 10 }
    return expect(DoserSchema.isValid(values)).resolves.toBe(true)
  })

  it('<DoserForm /> falls back missing schedule fields', () => {
    expect(mapDoserPropsToValues({
      doser: {
        name: 'partial doser',
        regiment: {
          enable: undefined,
          schedule: {}
        }
      }
    })).toMatchObject({
      name: 'partial doser',
      enable: true,
      month: '*',
      week: '*',
      day: '*',
      hour: '0',
      minute: '0',
      second: '0'
    })
  })

  const makeDoser = (overrides = {}) => ({
    id: '1',
    name: 'doser',
    jack: 'j1',
    pin: 0,
    stepper: {},
    type: 'peristaltic',
    regiment: { enable: true, schedule: {} },
    ...overrides
  })

  const makeComponent = (extra = {}) => {
    const component = new RawDoser({
      dosers: [makeDoser()],
      jacks: [],
      outlets: [],
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
      calibrateDoser: jest.fn(),
      saveCalibration: jest.fn(),
      ...extra
    })
    component.setState = jest.fn(update => {
      component.state = { ...component.state, ...update }
    })
    return component
  }

  it('<Main /> doserList renders one entry per doser', () => {
    const dosers = [
      makeDoser({ id: '1', name: 'doser B' }),
      makeDoser({ id: '2', name: 'doser A' })
    ]
    const component = makeComponent({ dosers })
    const items = component.doserList()
    expect(items).toHaveLength(2)
    expect(items[0].props.name).toBe('panel-doser-2')
    expect(dosers.map(item => item.name)).toEqual(['doser B', 'doser A'])
  })

  it('<Main /> doserList shows a read-only summary with edit and delete behind the actions menu (#3305)', () => {
    const component = makeComponent()
    const [item] = component.doserList()
    expect(item.props.separateEdit).toBe(true)
    expect(item.props.overflowActions).toBe(true)
    expect(item.props.actionsLabel).toBe('Actions for doser')
    const children = React.Children.toArray(item.props.children)
    expect(children[0].type).toBe(DoserSummary)
    expect(children[children.length - 1].type).toBe(DoserForm)
  })

  it('<Main /> doserList toggle enable calls update', () => {
    const update = jest.fn()
    const component = makeComponent({ update })
    const items = component.doserList()
    items[0].props.onToggleState()
    expect(update).toHaveBeenCalledWith('1', expect.objectContaining({ regiment: expect.objectContaining({ enable: false }) }))
  })

  it('<Main /> handleUpdateDoser calls update with normalized payload', () => {
    const update = jest.fn()
    const component = makeComponent({ update })
    component.handleUpdateDoser({
      id: '1', name: 'n', jack: 'j1', pin: '2', stepper: {}, type: 't',
      volume: '1.5', volume_per_second: '0.5', enable: true,
      duration: '10', speed: '100',
      month: '*', week: '*', day: '*', hour: '0', minute: '0', second: '0'
    })
    expect(update).toHaveBeenCalledWith('1', expect.objectContaining({ name: 'n', pin: 2 }))
  })

  it('<Main /> handleCreateDoser calls create and toggles form closed', () => {
    const create = jest.fn()
    const component = makeComponent({ create, dosers: [] })
    component.setState({ addDoser: true })
    component.handleCreateDoser({
      name: 'n', jack: 'j1', pin: '0', stepper: {}, type: 't',
      volume: '1', volume_per_second: '0', enable: true,
      duration: '5', speed: '50',
      month: '*', week: '*', day: '*', hour: '0', minute: '0', second: '0'
    })
    expect(create).toHaveBeenCalled()
    expect(component.state.addDoser).toBe(false)
  })

  it('<Main /> handleDeleteDoser calls confirm then delete', async () => {
    const del = jest.fn()
    const component = makeComponent({ delete: del })
    component.handleDeleteDoser(makeDoser())
    await Promise.resolve()
    expect(del).toHaveBeenCalledWith('1')
  })

  it('<Main /> calibrateDoser opens the calibration dialog for that pump, and closes it (#3303)', () => {
    const component = makeComponent()
    expect(component.calibrationDialog()).toBeNull()
    component.calibrateDoser({ stopPropagation: jest.fn() }, makeDoser())
    expect(component.state.calibrating).toBe('1')
    expect(component.calibrationDialog().props.doser.id).toBe('1')
    component.handleCloseCalibration()
    expect(component.calibrationDialog()).toBeNull()
  })

  it('<Main /> render shows add form when addDoser is true', () => {
    const component = makeComponent()
    component.setState({ addDoser: true })
    const tree = component.render()
    expect(tree).not.toBeNull()
  })

  it('<Main /> componentDidMount fetches usage per doser', () => {
    const fetchDoserUsage = jest.fn()
    const component = makeComponent({ fetchDoserUsage })
    component.componentDidMount()
    expect(fetchDoserUsage).toHaveBeenCalledWith('1')
  })

  it('<Main /> render returns EmptyState when dosers list is empty', () => {
    const component = makeComponent({ dosers: [] })
    const tree = component.render()
    expect(tree.props.title).toBe('No dosing pumps yet')
  })

  it('<Main /> DoserPrimitives renders sparkline with usage data', () => {
    const now = new Date()
    const dosers = [makeDoser()]
    const component = makeComponent({
      dosers,
      doserUsage: {
        1: { historical: [{ time: now.toISOString(), pump: 1 }] }
      },
      fetchDoserUsage: jest.fn()
    })
    const items = component.doserList()
    const primitives = items[0].props.children[0]
    const html = renderToStaticMarkup(primitives)
    expect(html).toContain('doser-1')
    expect(html).toContain('reefpi-range-selector')
  })

  it('<Main /> DoserPrimitives returns null when usage history is absent', () => {
    const component = makeComponent({
      doserUsage: { 1: {} },
      fetchDoserUsage: jest.fn()
    })
    const primitives = component.doserList()[0].props.children[0].props.children
    expect(renderToStaticMarkup(primitives)).toBe('')
  })
})

describe('Doser calibrate action (#3322)', () => {
  const pump = enable => ({ id: '1', name: 'Alk', regiment: { enable } })

  it('disables Calibrate and says why while the pump is on', () => {
    const html = renderToStaticMarkup(<CalibrateAction doser={pump(true)} onCalibrate={jest.fn()} />)
    expect(html).toContain('disabled=""')
    expect(html).toContain('aria-describedby="doser-calibrate-hint-1"')
    expect(html).toContain('id="doser-calibrate-hint-1"')
    expect(html).toContain('Turn the pump off to calibrate')
  })

  it('offers Calibrate while the pump is off', () => {
    const onCalibrate = jest.fn()
    const element = CalibrateAction({ doser: pump(false), onCalibrate })
    const html = renderToStaticMarkup(element)
    expect(html).not.toContain('disabled=""')
    expect(html).not.toContain('doser-calibrate-hint-1')
    expect(html).toContain('data-testid="smoke-doser-calibrate-1"')
    const button = element.props.children[0]
    const event = { stopPropagation: jest.fn() }
    button.props.onClick(event)
    expect(onCalibrate).toHaveBeenCalledWith(event, pump(false))
  })
})
