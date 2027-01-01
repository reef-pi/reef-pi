import React from 'react'
import { fetchInfo } from 'redux/actions/info'
import { connect } from 'react-redux'
import i18n from 'utils/i18n'
import ControllerSummary from '../ui_components/controller_summary'

const aboutText = (key, defaultValue) => i18n.t('configuration:about:' + key, { defaultValue })

// The controller answers "unknown" when its network interface has no IPv4
// address; say where to look instead of showing the bare word.
const ipAddress = ip => {
  if (ip !== 'unknown') return ip
  return (
    <span className='reefpi-about-unknown'>
      {aboutText('ip_unknown', 'Not found. Check the network interface in Settings.')}
    </span>
  )
}

class about extends React.Component {
  constructor (props) {
    super(props)
    this.state = {
      timer: window.setInterval(props.fetchInfo, 1800 * 1000)
    }
  }

  componentWillUnmount () {
    if (this.state && this.state.timer) {
      window.clearInterval(this.state.timer)
    }
  }

  render () {
    const info = this.props.info || {}
    const sections = [
      {
        title: aboutText('product', 'Product'),
        items: [
          { label: aboutText('version', 'Version'), value: info.version },
          {
            label: aboutText('website', 'Website'),
            value: <a className='reefpi-about-link' href='http://reef-pi.com'>reef-pi.com</a>
          },
          {
            label: aboutText('github', 'GitHub'),
            value: <a className='reefpi-about-link' href='https://github.com/reef-pi/reef-pi'>github.com/reef-pi/reef-pi</a>
          },
          {
            label: aboutText('copyright', 'Copyright'),
            value: `© ${new Date().getFullYear()} Ranjib Dey`
          }
        ]
      },
      {
        title: aboutText('controller_status', 'Controller status'),
        items: [
          { label: aboutText('current_time', 'Current time'), value: info.current_time },
          { label: aboutText('uptime', 'Started'), value: info.uptime },
          { label: aboutText('ip_address', 'IP address'), value: ipAddress(info.ip) },
          // The Pi's model on a Pi, else the operating system reef-pi runs on.
          { label: aboutText('hardware', 'Hardware'), value: info.model }
        ]
      }
    ]

    return (
      <div className='reefpi-core-page reefpi-about-page'>
        <ControllerSummary heading='h2' sections={sections} />
      </div>
    )
  }
}

const mapStateToProps = state => {
  return {
    info: state.info
  }
}

const mapDispatchToProps = dispatch => {
  return {
    fetchInfo: () => dispatch(fetchInfo(dispatch))
  }
}
const About = connect(
  mapStateToProps,
  mapDispatchToProps
)(about)
export { about as RawAbout }
export default About
