import EquipmentChart, { RawEquipmentChart } from './chart'
import { renderToStaticMarkup } from 'react-dom/server'
import { EQUIPMENT_POLL_INTERVAL_MS } from './utils'
import 'isomorphic-fetch'

const equipment = [
  { id: '1', name: 'Return', on: true },
  { id: '2', name: 'Skimmer', on: false }
]

describe('Equipment Chart', () => {
  afterEach(() => {
    jest.clearAllMocks()
    jest.useRealTimers()
  })

  it('renders an empty placeholder when equipment is missing', () => {
    const chart = new RawEquipmentChart({
      equipment: undefined,
      height: 200,
      fetchEquipment: jest.fn()
    })

    expect(chart.render().type).toBe('div')
    expect(EquipmentChart).toBeDefined()
  })

  it('lists each equipment with an On or Off chip (#3616)', () => {
    const originalEquipment = equipment.map(item => ({ ...item }))
    const chart = new RawEquipmentChart({ equipment, height: 180, fetchEquipment: jest.fn() })
    const markup = renderToStaticMarkup(chart.render())

    expect(markup).toContain('<span class="h6">equipment</span>')
    const items = [...markup.matchAll(/__name">([^<]+)<\/span><span class="[^"]*--(on|off)">([^<]+)</g)]
      .map(([, name, state, label]) => [name, state, label])
    expect(items).toEqual([['Return', 'on', 'On'], ['Skimmer', 'off', 'Off']])
    expect(markup).not.toMatch(/#[0-9a-f]{6}/i)
    expect(equipment).toEqual(originalEquipment)
  })

  it('polls equipment on mount and clears the timer on unmount', () => {
    jest.useFakeTimers()
    const dispatch = jest.fn()
    const fetchEquipment = jest.fn()
    const chart = new RawEquipmentChart({
      equipment,
      height: 200,
      dispatch,
      fetchEquipment
    })

    chart.componentDidMount()
    jest.advanceTimersByTime(EQUIPMENT_POLL_INTERVAL_MS)
    chart.componentWillUnmount()

    jest.advanceTimersByTime(EQUIPMENT_POLL_INTERVAL_MS)
    expect(fetchEquipment).toHaveBeenCalledTimes(1)
    expect(dispatch).toHaveBeenCalledTimes(1)
  })
})
