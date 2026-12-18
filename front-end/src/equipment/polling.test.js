import { watchEquipment } from './polling'
import React from 'react'
import { render } from '@testing-library/react'
import { Provider } from 'react-redux'
import EquipmentPanel from './ctrl_panel'
import { EQUIPMENT_POLL_INTERVAL_MS } from './utils'

it('shares a saved panel poll until the last panel leaves', () => {
  jest.useFakeTimers()
  try {
    const state = { equipment: [] }
    const store = { getState: () => state, dispatch: jest.fn(), subscribe: () => () => {} }
    const panels = extra => (
      <Provider store={store}>
        <EquipmentPanel />
        {extra && <EquipmentPanel />}
      </Provider>
    )
    const view = render(panels(true))
    jest.advanceTimersByTime(EQUIPMENT_POLL_INTERVAL_MS)
    expect(store.dispatch).toHaveBeenCalledTimes(1)
    view.rerender(panels(false))
    jest.advanceTimersByTime(EQUIPMENT_POLL_INTERVAL_MS)
    expect(store.dispatch).toHaveBeenCalledTimes(2)
    view.unmount()
    jest.advanceTimersByTime(EQUIPMENT_POLL_INTERVAL_MS)
    expect(store.dispatch).toHaveBeenCalledTimes(2)
  } finally {
    jest.useRealTimers()
  }
})

it('uses the simulation cadence, restores panel cadence and isolates stores', () => {
  jest.useFakeTimers()
  try {
    const a = jest.fn()
    const b = jest.fn()
    const stopPanel = watchEquipment(a)
    const stopOther = watchEquipment(b)
    const stopSimulation = watchEquipment(a, 5000)
    jest.advanceTimersByTime(60000)
    expect(a).toHaveBeenCalledTimes(12)
    expect(b).toHaveBeenCalledTimes(6)
    stopSimulation()
    stopOther()
    jest.advanceTimersByTime(10000)
    expect(a).toHaveBeenCalledTimes(13)
    expect(b).toHaveBeenCalledTimes(6)
    stopPanel()
    stopSimulation()
    expect(jest.getTimerCount()).toBe(0)
  } finally {
    jest.useRealTimers()
  }
})
