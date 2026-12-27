import React from 'react'
import i18n from 'utils/i18n'
import { isSignedIn, signIn, signOut } from './session_api'
import SignInConfidenceCard from '../design-system/ui_kits/reef-pi-app/shell/SignInConfidenceCard'
import Button from '../design-system/ui_kits/reef-pi-app/primitives/Button'
import BrandMark from '../design-system/ui_kits/reef-pi-app/shell/BrandMark'
import { Field, Input } from '../design-system/ui_kits/reef-pi-app/primitives/Form'

export default class SignIn extends React.Component {
  constructor (props) {
    super(props)
    this.state = {
      user: '',
      password: '',
      invalidCredentials: false,
      retryMinutes: null
    }
    this.handleLogin = this.handleLogin.bind(this)
    this.handleUserChange = this.handleUserChange.bind(this)
    this.handlePasswordChange = this.handlePasswordChange.bind(this)
  }

  static isSignedIn () {
    return isSignedIn()
  }

  static logout () {
    return signOut().then(() => {
      SignIn.refreshPage()
    })
  }

  // retryMinutes reads how long the server asks to wait after too many
  // attempts, in whole minutes, rounded up.
  static retryMinutes (response) {
    const seconds = parseInt(response.headers?.get('Retry-After'), 10)
    if (!(seconds > 0)) {
      return 1
    }
    return Math.ceil(seconds / 60)
  }

  /* istanbul ignore next */
  static refreshPage () {
    window.location.reload(true)
  }

  handleLogin (e) {
    this.setState({ invalidCredentials: false, retryMinutes: null })
    e.preventDefault()
    const creds = {
      user: this.state.user,
      password: this.state.password
    }
    const setState = this.setState.bind(this)
    return signIn(creds).then(response => {
      switch (response.status) {
        case 500:
          console.log('Internal Server Error')
          console.log(response)
          break
        case 200:
          SignIn.refreshPage()
          break
        case 429:
          setState({ retryMinutes: SignIn.retryMinutes(response) })
          break
        default:
          setState({ invalidCredentials: true })
          break
      }
      return response
    })
  }

  handleUserChange (e) {
    this.setState({ user: e.target.value })
  }

  handlePasswordChange (e) {
    this.setState({ password: e.target.value })
  }

  render () {
    return (
      <main className='sign-in-page'>
        <div className='sign-in-panel'>
          <div className='reefpi-brand sign-in-brand'>
            <BrandMark />
            <span className='reefpi-brand-text'>
              <span className='reefpi-brand-name'>reef-pi</span>
              <span className='reefpi-brand-tagline'>{i18n.t('nav:tagline')}</span>
            </span>
          </div>
          <form id='sign-in-form' data-testid='smoke-sign-in-form' className='sign-in-form'>
            <h1 className='reef-pi-title sign-in-title'>{i18n.t('signin:signin')}</h1>
            {this.state.invalidCredentials && (
              <div role='alert' className='sign-in-error'>
                {i18n.t('signin:invalidcredentials')}
              </div>
            )}
            {this.state.retryMinutes !== null && (
              <div role='alert' className='sign-in-error' data-testid='sign-in-too-many-attempts'>
                {i18n.t('signin:toomanyattempts', { minutes: this.state.retryMinutes })}
              </div>
            )}
            <Field label={i18n.t('signin:username')}>
              <Input
                onChange={this.handleUserChange}
                type='text'
                id='reef-pi-user'
                data-testid='smoke-sign-in-user'
                name='username'
                autoComplete='username'
                required
                autoFocus
              />
            </Field>
            <Field label={i18n.t('signin:password')}>
              <Input
                onChange={this.handlePasswordChange}
                type='password'
                id='reef-pi-pass'
                data-testid='smoke-sign-in-pass'
                name='password'
                autoComplete='current-password'
                required
              />
            </Field>
            <Button
              variant='primary'
              type='submit'
              id='btnSaveCreds'
              data-testid='smoke-sign-in-submit'
              onClick={this.handleLogin}
              style={{ width: '100%' }}
            >
              {i18n.t('signin:signin')}
            </Button>
          </form>
          <SignInConfidenceCard />
        </div>
      </main>
    )
  }
}
