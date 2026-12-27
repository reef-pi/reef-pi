import React from 'react'
import { render, fireEvent, screen, waitFor } from '@testing-library/react'
import { apiTokens as APITokens, MAX_TOKEN_NAME_LENGTH } from './api_tokens'
import { confirm } from 'utils/confirm'

jest.mock('utils/confirm', () => ({
  confirm: jest.fn()
}))

const tokens = [
  { id: '1', name: 'home-assistant', created_at: '2026-12-01T10:00:00Z', last_used_at: '2026-12-26T09:00:00Z' },
  { id: '2', name: 'backup-cron', created_at: '2026-11-02T10:00:00Z' }
]

const props = overrides => ({
  tokens,
  fetchTokens: jest.fn(),
  createToken: jest.fn(),
  deleteToken: jest.fn(),
  ...overrides
})

describe('<APITokens />', () => {
  afterEach(() => {
    jest.clearAllMocks()
  })

  it('loads and lists tokens', () => {
    const p = props()
    render(<APITokens {...p} />)
    expect(p.fetchTokens).toHaveBeenCalled()
    expect(screen.getByText('home-assistant')).toBeTruthy()
    expect(screen.getByText('backup-cron')).toBeTruthy()
  })

  it('shows an empty state without tokens', () => {
    const { container } = render(<APITokens {...props({ tokens: [] })} />)
    expect(container.querySelector('.reefpi-list-empty')).toBeTruthy()
  })

  it('refuses an empty or too long name', () => {
    const p = props()
    const { container } = render(<APITokens {...p} />)
    const name = container.querySelector('#reef-pi-api-token-name')
    const create = container.querySelector('.reefpi-api-tokens .reefpi-button--primary')

    fireEvent.change(name, { target: { value: '   ' } })
    fireEvent.click(create)
    expect(p.createToken).not.toHaveBeenCalled()
    expect(name.getAttribute('aria-invalid')).toBe('true')

    fireEvent.change(name, { target: { value: 'a'.repeat(MAX_TOKEN_NAME_LENGTH + 1) } })
    fireEvent.click(create)
    expect(p.createToken).not.toHaveBeenCalled()

    fireEvent.change(name, { target: { value: 'tab\tname' } })
    fireEvent.click(create)
    expect(p.createToken).not.toHaveBeenCalled()
  })

  it('shows a new token once, until dismissed', async () => {
    const p = props({
      createToken: jest.fn((name, onCreated) => onCreated({ id: '3', name, token: 'reefpi_secret', created_at: '2026-12-26T10:00:00Z' }))
    })
    const { container } = render(<APITokens {...p} />)
    fireEvent.change(container.querySelector('#reef-pi-api-token-name'), { target: { value: ' ha ' } })
    fireEvent.click(container.querySelector('.reefpi-api-tokens .reefpi-button--primary'))

    expect(p.createToken).toHaveBeenCalledWith('ha', expect.any(Function))
    const value = await waitFor(() => container.querySelector('#reef-pi-api-token-value'))
    expect(value.value).toBe('reefpi_secret')
    expect(value.readOnly).toBe(true)
    expect(container.querySelector('#reef-pi-api-token-name').value).toBe('')

    const done = container.querySelector('.reefpi-api-token-created .reefpi-button--primary')
    fireEvent.click(done)
    expect(container.querySelector('#reef-pi-api-token-value')).toBeNull()
  })

  it('copies the token with the clipboard API', async () => {
    const writeText = jest.fn(() => Promise.resolve())
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    const p = props({
      createToken: jest.fn((name, onCreated) => onCreated({ id: '3', name, token: 'reefpi_secret' }))
    })
    const { container } = render(<APITokens {...p} />)
    fireEvent.change(container.querySelector('#reef-pi-api-token-name'), { target: { value: 'ha' } })
    fireEvent.click(container.querySelector('.reefpi-api-tokens .reefpi-button--primary'))
    const copy = await waitFor(() => container.querySelector('.reefpi-api-token-created .reefpi-button--secondary'))
    const before = copy.textContent
    fireEvent.click(copy)
    expect(writeText).toHaveBeenCalledWith('reefpi_secret')
    await waitFor(() => expect(copy.textContent).not.toBe(before))
    delete navigator.clipboard
  })

  it('revokes a token only after confirmation', async () => {
    const p = props()
    confirm.mockImplementationOnce(() => Promise.reject(new Error('cancelled')))
    const { container } = render(<APITokens {...p} />)
    const revoke = container.querySelectorAll('.reefpi-button--danger')
    fireEvent.click(revoke[1])
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1))
    expect(p.deleteToken).not.toHaveBeenCalled()

    confirm.mockImplementationOnce(() => Promise.resolve())
    fireEvent.click(revoke[1])
    await waitFor(() => expect(p.deleteToken).toHaveBeenCalledWith('2'))
  })
})
