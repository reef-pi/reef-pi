import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { AtoSummary, RawATOMain } from './main'
import New from './new'
import { List } from '../../design-system/ui_kits/reef-pi-app/primitives/List'
import 'isomorphic-fetch'

jest.mock('utils/confirm', () => ({
  confirm: jest.fn().mockImplementation(() => Promise.resolve(true))
}))

const ato = {
  id: '1', name: 'Top-off', enable: true,
  inlet: 'inlet1', period: 60, debounce: 0,
  control: true, pump: { id: 'pump1' },
  sensor: { readings: [] }
}
const equipment = [{ id: 'pump1', name: 'ATO Pump' }]
const inlets = [{ id: 'inlet1', name: 'Float Switch' }]
const macros = []

describe('ATO Main', () => {
  const makeProps = (extra = {}) => ({
    atos: [ato],
    equipment,
    inlets,
    macros,
    atoUsage: {},
    fetchATOs: jest.fn(),
    fetchEquipment: jest.fn(),
    fetchInlets: jest.fn(),
    fetchATOUsage: jest.fn(),
    delete: jest.fn(),
    update: jest.fn(),
    reset: jest.fn(),
    ...extra
  })

  afterEach(() => {
    jest.clearAllMocks()
  })

  it('fetches ATO dependencies on mount', () => {
    const props = makeProps()
    const component = new RawATOMain(props)

    component.componentDidMount()

    expect(props.fetchATOs).toHaveBeenCalled()
    expect(props.fetchEquipment).toHaveBeenCalled()
    expect(props.fetchInlets).toHaveBeenCalled()
  })

  it('fetches usage when ATO controllers arrive after mount', () => {
    const fetchATOUsage = jest.fn()
    const component = new RawATOMain(makeProps({ fetchATOUsage }))

    component.componentDidUpdate({ atos: [] })

    expect(fetchATOUsage).toHaveBeenCalledWith('1')
  })

  it('renders a collapsible entry for each ATO', () => {
    const atos = [
      { ...ato, id: '1', name: 'Top-off B' },
      { ...ato, id: '2', name: 'Top-off A' }
    ]
    const component = new RawATOMain(makeProps({ atos }))
    const panels = component.probeList()

    expect(panels).toHaveLength(2)
    expect(panels[0].props.name).toBe('panel-ato-2')
    expect(atos.map(item => item.name)).toEqual(['Top-off B', 'Top-off A'])
  })

  it('renders with an empty ATO list', () => {
    const component = new RawATOMain(makeProps({ atos: [] }))
    const panels = component.probeList()

    expect(panels).toHaveLength(0)
  })

  it('renders the add-new section', () => {
    const component = new RawATOMain(makeProps())
    const tree = component.render()
    const [newATO, list] = tree.props.children

    expect(newATO.type).toBe(New)
    expect(list.type).toBe(List)
  })

  it('handleSubmit normalizes values and calls update (equipment control)', () => {
    const update = jest.fn()
    const component = new RawATOMain(makeProps({ update }))
    component.handleSubmit({
      id: '1', name: 'Top-off', enable: true,
      inlet: 'inlet1', period: '60', debounce: '0',
      control: 'equipment', pump: { id: 'pump1' },
      disable_on_alert: false, one_shot: false,
      notify: false, maxAlert: 10
    })
    expect(update).toHaveBeenCalledWith('1', expect.objectContaining({
      control: true,
      is_macro: false,
      period: 60
    }))
  })

  it('handleSubmit normalizes values and calls update (macro control)', () => {
    const update = jest.fn()
    const component = new RawATOMain(makeProps({ update }))
    component.handleSubmit({
      id: '1', name: 'Top-off', enable: true,
      inlet: 'inlet1', period: '30', debounce: '5', one_shot_timeout: '80',
      control: 'macro', pump: { id: 'pump1' },
      disable_on_alert: true, one_shot: true,
      notify: true, maxAlert: 5
    })
    expect(update).toHaveBeenCalledWith('1', expect.objectContaining({
      control: true,
      is_macro: true,
      one_shot_timeout: 80,
      debounce: 5
    }))
  })

  it('handleSubmit with non-control type sets control to false', () => {
    const update = jest.fn()
    const component = new RawATOMain(makeProps({ update }))
    component.handleSubmit({
      id: '1', name: 'Top-off', enable: true,
      inlet: 'inlet1', period: '60', debounce: '',
      control: 'none', pump: {},
      disable_on_alert: false, one_shot: false,
      notify: false, maxAlert: 0
    })
    expect(update).toHaveBeenCalledWith('1', expect.objectContaining({
      control: false,
      is_macro: false,
      debounce: 0
    }))
  })

  it('handleDelete calls confirm then delete', async () => {
    const del = jest.fn()
    const component = new RawATOMain(makeProps({ delete: del }))
    component.handleDelete(ato)
    await Promise.resolve()
    expect(del).toHaveBeenCalledWith('1')
  })

  it('handleReset calls confirm then reset', async () => {
    const reset = jest.fn()
    const component = new RawATOMain(makeProps({ reset }))
    component.handleReset(ato)
    await Promise.resolve()
    expect(reset).toHaveBeenCalledWith('1')
  })

  it('probeList toggle state calls update with flipped enable', () => {
    const update = jest.fn()
    const component = new RawATOMain(makeProps({ update }))
    const items = component.probeList()
    items[0].props.onToggleState()
    expect(update).toHaveBeenCalledWith('1', expect.objectContaining({ enable: false }))
  })

  it('fetches usage and renders monitoring primitives', () => {
    const fetchATOUsage = jest.fn()
    const now = new Date()
    const component = new RawATOMain(makeProps({
      fetchATOUsage,
      atoUsage: {
        1: {
          historical: [
            { time: now.toISOString(), pump: 1 },
            { time: new Date(now.getTime() - 3600000).toISOString(), pump: 0 }
          ]
        }
      }
    }))

    component.componentDidMount()
    const children = component.probeList()[0].props.children

    expect(fetchATOUsage).toHaveBeenCalledWith('1')
    expect(children[0].props.ato).toBe(ato)
    expect(children[0].props.usage.historical).toHaveLength(2)
    expect(children[1].props.data).toBe(ato)
  })

  it('renders dashboard primitives with filtered historical usage', () => {
    const now = new Date()
    const component = new RawATOMain(makeProps({
      atoUsage: {
        1: {
          historical: [
            { time: now.toISOString(), pump: 1 },
            { time: new Date(now.getTime() - 3600000).toISOString(), pump: 0 },
            { time: new Date(now.getTime() - 3 * 86400000).toISOString(), pump: 1 }
          ]
        }
      }
    }))

    const primitives = component.probeList()[0].props.children[0]
    const html = renderToStaticMarkup(primitives)

    expect(html).toContain('ato-1')
    expect(html).toContain('reefpi-range-selector')
  })

  it('shows an honest empty usage state when usage history is not available', () => {
    const component = new RawATOMain(makeProps({ atoUsage: { 1: {} } }))

    const html = renderToStaticMarkup(component.probeList()[0].props.children[0])
    expect(html).toContain('No top-off usage yet')
    expect(html).toContain('Sensor &amp; timing')
    expect(html).toContain('Safety &amp; alerts')
  })

  it('render shows EmptyState when atos list is empty', () => {
    const component = new RawATOMain(makeProps({ atos: [] }))
    const tree = component.render()
    expect(tree.props.title).toBe('No ATO configured')
  })
})

it('labels detail history with pump seconds and a visible selected extent', () => {
  jest.useFakeTimers().setSystemTime(new Date(2026, 11, 27, 15, 30))
  try {
    const html = renderToStaticMarkup(
      <AtoSummary
        ato={ato}
        usage={{ historical: [{ time: 'Dec-27-15:00, 2026', pump: 5 }] }}
        inlets={inlets}
        equipment={equipment}
        macros={macros}
      />
    )

    expect(html).toContain('Showing last 1 day')
    expect(html).toContain('aria-label="Top-off top-off usage history, last 1d"')
    expect(html).toContain('5 s')
    expect(html).toContain('data-axis="x"')
    expect(html).toContain('data-axis="y"')
  } finally {
    jest.useRealTimers()
  }
})
