import React, { act } from 'react'
import { render, screen, fireEvent } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import Equipment from './equipment'
import { List } from '../../design-system/ui_kits/reef-pi-app/primitives/List'
import ViewEquipment from './view_equipment'
import EditEquipment from './edit_equipment'
import EquipmentForm from './equipment_form'
import { RawEquipmentChart } from './chart'
import { RawEquipmentMain } from './main'
import { buildEquipmentPayload, SORT_NAME_AZ, SORT_NAME_ZA, SORT_ON_FIRST, SORT_OFF_FIRST, sortEquipment } from './utils'
import 'isomorphic-fetch'
import * as Alert from '../utils/alert'
jest.mock('utils/confirm', () => {
  return {
    confirm: jest
      .fn()
      .mockImplementation(() => {
        return new Promise(resolve => {
          return resolve(true)
        })
      })
      .bind(this)
  }
})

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

describe('Equipment ui', () => {
  const eqs = [{ id: '1', outlet: '1', name: 'Foo', on: true }]
  const outlets = [{ id: '1', name: 'O1' }]
  const click = (node, event = {}) => {
    act(() => {
      node.props.onClick(event)
    })
  }

  beforeEach(() => {
    jest.spyOn(Alert, 'showError')
  })

  afterEach(() => {
    jest.clearAllMocks()
  })

  it('<Main />', () => {
    const props = {
      outlets,
      equipment: eqs,
      fetch: jest.fn(),
      fetchOutlets: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn()
    }
    const component = new RawEquipmentMain(props)

    component.componentDidMount()

    expect(props.fetch).toHaveBeenCalled()
    expect(props.fetchOutlets).toHaveBeenCalled()
    expect(component.render().props.className).toBe('reefpi-core-page')
  })

  it('<Main /> toggles add form and creates equipment payloads', () => {
    const props = {
      outlets,
      equipment: [],
      fetch: jest.fn(),
      fetchOutlets: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn()
    }
    const component = new RawEquipmentMain(props)
    component.setState = update => { component.state = { ...component.state, ...update } }

    component.handleToggleAddEquipmentDiv()
    expect(component.state.addEquipment).toBe(true)

    component.handleAddEquipment({ name: 'Return Pump', outlet: '1', on: true, stay_off_on_boot: true, boot_delay: '12' })
    expect(props.create).toHaveBeenCalledWith({ name: 'Return Pump', outlet: '1', stay_off_on_boot: true, boot_delay: 12 })
    expect(component.state.addEquipment).toBe(false)
  })

  it('<Main /> changes sort mode and renders sorted equipment items', () => {
    const component = new RawEquipmentMain({
      outlets,
      equipment: [
        { id: '1', outlet: '1', name: 'Beta', on: true },
        { id: '2', outlet: '1', name: 'Alpha', on: false }
      ],
      fetch: jest.fn(),
      fetchOutlets: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn()
    })
    component.setState = update => { component.state = { ...component.state, ...update } }

    component.handleSortChange({ target: { value: SORT_NAME_ZA } })
    expect(component.state.sortMode).toBe(SORT_NAME_ZA)

    const rendered = component.render()
    const equipmentItems = collectElements(rendered, node => node.type === Equipment)
    expect(equipmentItems.map(item => item.props.equipment.name)).toEqual(['Beta', 'Alpha'])
  })

  it('<Main /> puts Add equipment and Sort in a page toolbar above the list', () => {
    const { container } = render(
      <RawEquipmentMain
        outlets={outlets}
        equipment={eqs}
        fetch={jest.fn()}
        fetchOutlets={jest.fn()}
        create={jest.fn()}
        update={jest.fn()}
        delete={jest.fn()}
      />
    )

    const toolbar = container.querySelector('.reefpi-page-toolbar')
    const list = container.querySelector('.reefpi-list')
    expect(toolbar).toBeTruthy()
    expect(toolbar.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(toolbar.querySelector('[data-testid="smoke-equipment-add-toggle"]').textContent).toContain('Add equipment')
    expect(toolbar.querySelector('#equipment-sort')).toBeTruthy()
  })

  it('sortEquipment supports all sort modes without mutating input', () => {
    const unsorted = [
      { id: '1', name: 'Beta', on: false },
      { id: '2', name: 'Alpha', on: true }
    ]
    expect(sortEquipment(unsorted, SORT_NAME_AZ).map(e => e.name)).toEqual(['Alpha', 'Beta'])
    expect(sortEquipment(unsorted, SORT_NAME_ZA).map(e => e.name)).toEqual(['Beta', 'Alpha'])
    expect(sortEquipment(unsorted, SORT_ON_FIRST).map(e => e.name)).toEqual(['Alpha', 'Beta'])
    expect(sortEquipment(unsorted, SORT_OFF_FIRST).map(e => e.name)).toEqual(['Beta', 'Alpha'])
    expect(unsorted.map(e => e.name)).toEqual(['Beta', 'Alpha'])
  })

  it('buildEquipmentPayload preserves existing fields and applies updates', () => {
    expect(buildEquipmentPayload(eqs[0], { on: false })).toEqual({
      id: '1',
      name: 'Foo',
      on: false,
      outlet: '1',
      stay_off_on_boot: undefined,
      boot_delay: 0
    })
  })

  it('<Equipment />', () => {
    const instance = new Equipment({ equipment: eqs[0], update: () => Promise.resolve(true), delete: () => true, outlets })
    expect(instance.selectedOutlet().name).toBe('O1')
  })

  it('should handle delete', () => {
    const instance = new Equipment({ equipment: eqs[0], update: () => Promise.resolve(true), delete: () => true, outlets })
    const ev = {
      stopPropagation: () => {}
    }
    instance.handleDelete(ev)
  })

  it('should handle submit', () => {
    const instance = new Equipment({
      equipment: eqs[0],
      update: () => Promise.resolve(true),
      delete: () => true,
      outlets
    })
    instance.setState = update => { instance.state = { ...instance.state, ...update } }
    const values = {
      id: 1,
      name: 'test',
      outlet: 3,
      on: false
    }
    instance.handleSubmit(values)
  })

  it('should handle an unrecognized outlet', () => {
    const instance = new Equipment({
      equipment: eqs[0],
      update: () => Promise.resolve(true),
      delete: () => true,
      outlets: [{ id: '2', name: 'O1' }]
    })
    expect(instance.selectedOutlet()).toEqual({ name: '' })
  })

  it('should toggle edit', () => {
    const instance = new Equipment({
      equipment: eqs[0],
      update: () => Promise.resolve(true),
      delete: () => true,
      outlets: [{ id: '2', name: 'O1' }]
    })
    instance.setState = update => { instance.state = { ...instance.state, ...update } }

    const e = {
      stopPropagation: () => {}
    }
    instance.handleToggleEdit(e)
    expect(instance.state.readOnly).toBe(false)
  })

  it('<ViewEquipment />', () => {
    const tree = ViewEquipment(
      { equipment: eqs[0], outletName: 'O1', onStateChange: () => true, onDelete: () => true, onEdit: () => true }
    )
    expect(tree.type).toBe('div')
  })

  it('<ViewEquipment /> off', () => {
    const tree = ViewEquipment(
      { equipment: { ...eqs[0], on: false }, outletName: 'O1', onStateChange: () => true, onDelete: () => true, onEdit: () => true }
    )
    expect(tree.type).toBe('div')
  })

  it('<EditEquipment />', () => {
    const unsortedOutlets = [
      { id: '1', name: 'Outlet B' },
      { id: '2', name: 'Outlet A' }
    ]
    const tree = EditEquipment({
      actionLabel: 'save',
      values: { id: 1, name: '', outlet: '', stay_off_on_boot: false, boot_delay: 0 },
      errors: {},
      touched: {},
      update: () => true,
      delete: () => true,
      outlets: unsortedOutlets,
      handleBlur: () => true,
      submitForm: () => true,
      handleChange: () => true
    })
    expect(tree.type).toBe('form')
    expect(unsortedOutlets.map(outlet => outlet.name)).toEqual(['Outlet B', 'Outlet A'])
  })

  it('<EditEquipment /> New Item', () => {
    const tree = EditEquipment({
      actionLabel: 'save',
      values: { id: null, name: '', outlet: '', stay_off_on_boot: false, boot_delay: 0 },
      errors: {},
      touched: {},
      update: () => true,
      delete: () => true,
      outlets: [{ id: '1', name: 'O1' }],
      handleBlur: () => true,
      submitForm: () => true,
      handleChange: () => true
    })
    expect(tree.type).toBe('form')
  })

  it('<EditEquipment /> should submit', () => {
    const submitForm = jest.fn()
    const tree = EditEquipment({
      actionLabel: 'save',
      values: { id: null, name: '', outlet: '', stay_off_on_boot: false, boot_delay: 0 },
      errors: {},
      touched: {},
      update: () => true,
      delete: () => true,
      handleBlur: () => true,
      submitForm,
      handleChange: () => true,
      isValid: true,
      dirty: true,
      outlets: [{ id: '1', name: 'O1' }]
    })
    tree.props.onSubmit({ preventDefault: () => {} })
    expect(submitForm).toHaveBeenCalled()
    expect(Alert.showError).not.toHaveBeenCalled()
  })

  it('<EditEquipment /> should show alert when invalid', () => {
    const submitForm = jest.fn()
    const tree = EditEquipment({
      actionLabel: 'save',
      values: { id: null, name: '', outlet: '', stay_off_on_boot: false, boot_delay: 0 },
      errors: {},
      touched: {},
      update: () => true,
      delete: () => true,
      handleBlur: () => true,
      submitForm,
      handleChange: () => true,
      isValid: false,
      dirty: true,
      outlets: [{ id: '1', name: 'O1' }]
    })
    tree.props.onSubmit({ preventDefault: () => {} })
    expect(submitForm).toHaveBeenCalled()
    expect(Alert.showError).toHaveBeenCalled()
  })

  it('<EquipmentForm />', () => {
    const html = renderToStaticMarkup(
      <EquipmentForm
        actionLabel='save'
        values={{ id: null }}
        update={() => true}
        delete={() => true}
        handleBlur={() => true}
        onSubmit={() => true}
        isValid={false}
        outlets={[{ id: '1', name: 'O1' }]}
      />
    )
    expect(html).toContain('smoke-equipment-name')
  })

  it('<EquipmentForm /> maps defaults for create mode', () => {
    const html = renderToStaticMarkup(
      <EquipmentForm
        actionLabel='add'
        outlets={[{ id: '1', name: 'O1' }]}
        onSubmit={() => true}
      />
    )

    expect(html).toContain('name="name"')
    expect(html).toContain('name="outlet"')
    expect(html).toContain('name="boot_delay"')
    expect(html).toContain('value="0"')
  })

  it('<EquipmentForm /> maps edit values including boot flags', () => {
    const html = renderToStaticMarkup(
      <EquipmentForm
        actionLabel='save'
        equipment={{
          id: 'eq-1',
          name: 'Heater',
          outlet: '1',
          on: true,
          stay_off_on_boot: true,
          boot_delay: 15
        }}
        outlets={[{ id: '1', name: 'O1' }]}
        remove
        onSubmit={() => true}
      />
    )

    expect(html).toContain('value="Heater"')
    expect(html).toContain('value="15"')
    expect(html).toContain('checked=""')
  })

  it('<Chart />', () => {
    jest.useFakeTimers()
    const fetchEquipment = jest.fn()
    const equipment = [
      { id: '1', outlet: '1', name: 'Foo', on: true },
      { id: '2', outlet: '2', name: 'Bar', on: false }
    ]
    const originalEquipment = equipment.map(eq => ({ ...eq }))
    const component = new RawEquipmentChart({ equipment, fetchEquipment, dispatch: jest.fn(), height: 200 })

    component.componentDidMount()

    expect(fetchEquipment).toHaveBeenCalled()
    const rendered = component.render()
    expect(rendered.props.style).toBeTruthy()
    const chart = rendered.props.children[1].props.children
    expect(chart.props.data).toEqual([
      { id: '1', outlet: '1', name: 'Foo', on: true, onstate: 1, offstate: undefined },
      { id: '2', outlet: '2', name: 'Bar', on: false, onstate: undefined, offstate: 1 }
    ])
    expect(equipment).toEqual(originalEquipment)
    component.componentWillUnmount()
    jest.useRealTimers()
  })

  it('<Chart />', () => {
    const component = new RawEquipmentChart({ equipment: undefined, fetchEquipment: jest.fn(), height: 200 })
    expect(component.render().type).toBe('div')
  })

  it('<EquipmentForm /> handleSubmit calls onSubmit with validated values', async () => {
    const onSubmit = jest.fn()
    render(
      <EquipmentForm
        actionLabel='save'
        outlets={[{ id: '1', name: 'O1' }]}
        onSubmit={onSubmit}
      />
    )

    await act(async () => {
      fireEvent.change(screen.getByTestId('smoke-equipment-name'), { target: { value: 'Heater' } })
      fireEvent.change(screen.getByTestId('smoke-equipment-outlet'), { target: { value: '1' } })
    })

    await act(async () => {
      fireEvent.submit(screen.getByTestId('smoke-equipment-submit').closest('form'))
    })

    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ name: 'Heater', outlet: '1' }))
  })

  it('Equipment.handleStateChange refreshes the list without re-posting an update', () => {
    const refresh = jest.fn()
    const update = jest.fn()
    const component = new Equipment({ equipment: { id: '1', name: 'A', outlet: '1' }, outlets: [], update, refresh, delete: jest.fn() })
    component.handleStateChange('1', { on: true })
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(update).not.toHaveBeenCalled()

    const noRefresh = new Equipment({ equipment: { id: '1', name: 'A', outlet: '1' }, outlets: [], update, delete: jest.fn() })
    expect(() => noRefresh.handleStateChange('1', { on: true })).not.toThrow()
  })
})
