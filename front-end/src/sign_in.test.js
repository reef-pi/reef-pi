import SignIn from './sign_in'
import { mountClassComponent } from '../test/class_component'
import 'isomorphic-fetch'

describe('SignIn', () => {
  beforeEach(() => {
    SignIn.refreshPage = jest.fn().mockImplementation(() => true)
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200
    })
  })

  afterEach(() => {
    jest.resetAllMocks()
  })

  it('handles login status transitions', async () => {
    const instance = mountClassComponent(SignIn)

    instance.handleUserChange({ target: { value: 'foo' } })
    instance.handlePasswordChange({ target: { value: 'bar' } })

    await instance.handleLogin({
      preventDefault: () => true
    })
    expect(global.fetch).toHaveBeenLastCalledWith('/auth/signin', {
      method: 'POST',
      credentials: 'same-origin',
      headers: expect.any(Headers),
      body: JSON.stringify({
        user: 'foo',
        password: 'bar'
      })
    })
    expect(SignIn.refreshPage).toHaveBeenCalledTimes(1)

    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 500
    })
    await instance.handleLogin({
      preventDefault: () => true
    })
    expect(SignIn.refreshPage).toHaveBeenCalledTimes(1)
    expect(instance.state.invalidCredentials).toBe(false)

    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 401
    })
    await instance.handleLogin({
      preventDefault: () => true
    })
    expect(SignIn.refreshPage).toHaveBeenCalledTimes(1)
    expect(instance.state.invalidCredentials).toBe(true)
    expect(instance.state.retryMinutes).toBe(null)

    // Too many attempts: the server says how long to wait.
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 429,
      headers: new Headers({ 'Retry-After': '900' })
    })
    await instance.handleLogin({
      preventDefault: () => true
    })
    expect(instance.state.invalidCredentials).toBe(false)
    expect(instance.state.retryMinutes).toBe(15)
  })

  it('rounds the retry delay up to whole minutes', () => {
    const res = retryAfter => ({ headers: new Headers(retryAfter === undefined ? {} : { 'Retry-After': retryAfter }) })
    expect(SignIn.retryMinutes(res('5'))).toBe(1)
    expect(SignIn.retryMinutes(res('61'))).toBe(2)
    expect(SignIn.retryMinutes(res('900'))).toBe(15)
    expect(SignIn.retryMinutes(res(undefined))).toBe(1)
    expect(SignIn.retryMinutes(res('soon'))).toBe(1)
    expect(SignIn.retryMinutes({})).toBe(1)
  })

  it('exercises sign-in statics', async () => {
    await SignIn.logout()
    expect(global.fetch).toHaveBeenLastCalledWith('/auth/signout', {
      method: 'GET',
      credentials: 'same-origin',
      headers: expect.any(Headers)
    })
    expect(SignIn.refreshPage).toHaveBeenCalledTimes(1)

    global.fetch = jest.fn().mockResolvedValue({ ok: true, status: 200 })
    await expect(SignIn.isSignedIn()).resolves.toBe(true)
    expect(global.fetch).toHaveBeenLastCalledWith('/api/me', {
      method: 'GET',
      credentials: 'same-origin',
      headers: expect.any(Headers)
    })
  })
})
