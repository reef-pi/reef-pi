import New, { RawNewJournal } from './new'
import JournalForm from './form'
import fetchMock from 'fetch-mock'
import 'isomorphic-fetch'

// The toggle and the form, as the AddBar shows them.
const children = component => {
  const { open, onClick, form } = component.render().props
  return [{ props: { open, onClick } }, form || undefined]
}

describe('<New />', () => {
  beforeEach(() => {
    fetchMock.mockGlobal()
  })

  afterEach(() => {
    fetchMock.hardReset()
  })

  it('renders collapsed without a journal form', () => {
    const component = new RawNewJournal({ createJournal: jest.fn() })
    expect(() => component.render()).not.toThrow()
    expect(children(component)[0].props.open).toBe(false)
    expect(children(component)[1]).toBeUndefined()
    expect(New).toBeDefined()
  })

  it('renders the journal form when expanded', () => {
    const component = new RawNewJournal({ createJournal: jest.fn() })
    component.setState = jest.fn(update => {
      component.state = { ...component.state, ...update }
    })
    children(component)[0].props.onClick()
    expect(children(component)[0].props.open).toBe(true)
    expect(children(component)[1].type).toBe(JournalForm)
    expect(children(component)[1].props.onSubmit).toBe(component.handleSubmit)
  })

  it('starts expanded when opened from the empty state', () => {
    const component = new RawNewJournal({ initiallyExpanded: true, createJournal: jest.fn() })

    expect(component.state.add).toBe(true)
    expect(children(component)[1].type).toBe(JournalForm)
  })

  it('toggles expanded state and resets draft values', () => {
    const component = new RawNewJournal({ createJournal: jest.fn() })
    component.state = {
      name: 'old name',
      description: 'old description',
      unit: 'ppt',
      add: false
    }
    component.setState = jest.fn(update => {
      component.state = { ...component.state, ...update }
    })
    component.handleToggle()
    expect(component.state).toEqual({
      name: '',
      description: '',
      unit: '',
      add: true
    })
    component.state.name = 'next name'
    component.state.description = 'next description'
    component.state.unit = 'dKH'
    component.handleToggle()
    expect(component.state).toEqual({
      name: '',
      description: '',
      unit: '',
      add: false
    })
  })

  it('submits only journal fields and collapses the form', () => {
    const createJournal = jest.fn()
    const component = new RawNewJournal({ createJournal })
    component.setState = jest.fn(update => {
      component.state = { ...component.state, ...update }
    })
    component.handleToggle()
    expect(component.state.add).toBe(true)
    component.handleSubmit({ id: 7, name: 'test', description: 'desc', unit: 'pH', ignored: true })
    expect(createJournal).toHaveBeenCalledWith({ name: 'test', description: 'desc', unit: 'pH' })
    expect(component.state.add).toBe(false)
  })
})
