import React from 'react'
import { watchEquipment } from 'equipment/polling'
import { updateEquipment } from 'redux/actions/equipment'
import { connect } from 'react-redux'
import Config from './config'
import SavedCharts from './saved_charts'
import { fetchDashboard } from 'redux/actions/dashboard'
import i18n from 'utils/i18n'
import controllerName from 'utils/controllerName'
import DashboardV2 from '../../design-system/ui_kits/reef-pi-app/dashboard/DashboardV2'
import { buildEquipmentPayload } from 'equipment/utils'
import Button from '../../design-system/ui_kits/reef-pi-app/primitives/Button'

// The API reports equipment as { on: boolean }; the dashboard strip renders { state: 'on' | 'off' }.
export const equipmentStripItems = (equipment = []) =>
  equipment.map(item => ({ ...item, state: item.on ? 'on' : 'off' }))

export class RawDashboardMain extends React.Component {
  constructor (props) {
    super(props)
    this.state = {
      showConfig: false
    }
    this.handleToggle = this.handleToggle.bind(this)
    this.handleEquipmentToggle = this.handleEquipmentToggle.bind(this)
  }

  componentDidMount () {
    this.props.fetchDashboard()
  }

  handleToggle () {
    this.setState({ showConfig: !this.state.showConfig })
  }

  handleEquipmentToggle (id, next) {
    const eq = (this.props.equipment || []).find(e => String(e.id) === String(id))
    if (!eq) return
    this.props.updateEquipment(parseInt(id), buildEquipmentPayload(eq, { on: next === 'on' }))
  }

  render () {
    if (this.state.showConfig) {
      return (
        <div key='content'>
          <div style={{ marginBottom: 'var(--reefpi-space-sm)' }}>
            <Config />
          </div>
          <Button
            variant='secondary'
            onClick={this.handleToggle}
            id='configure-dashboard'
            data-testid='smoke-dashboard-configure'
          >
            {i18n.t('dashboard:back_to_dashboard')}
          </Button>
        </div>
      )
    }

    return (
      <DashboardV2
        displayName={this.props.displayName}
        capabilities={this.props.capabilities}
        equipment={equipmentStripItems(this.props.equipment)}
        temperatureControllers={this.props.temperatureControllers}
        phProbes={this.props.phProbes}
        atos={this.props.atos}
        onToggle={this.handleEquipmentToggle}
        watchEquipment={this.props.devMode ? this.props.watchEquipment : undefined}
        onConfigure={this.handleToggle}
        sseEndpoint='/api/alerts'
      >
        <SavedCharts config={this.props.config} />
      </DashboardV2>
    )
  }
}

export const mapStateToProps = state => {
  return {
    displayName: controllerName(state.info),
    config: state.dashboard,
    capabilities: {
      temperature: state.capabilities?.temperature,
      ph: state.capabilities?.ph,
      ato: state.capabilities?.ato,
      equipment: state.capabilities?.equipment
    },
    equipment: state.equipment,
    devMode: state.capabilities?.dev_mode,
    temperatureControllers: state.tcs,
    phProbes: state.phprobes,
    atos: state.atos
  }
}

const mapDispatchToProps = dispatch => {
  return {
    fetchDashboard: () => dispatch(fetchDashboard()),
    watchEquipment: interval => watchEquipment(dispatch, interval),
    updateEquipment: (id, payload) => dispatch(updateEquipment(id, payload))
  }
}

const Dashboard = connect(
  mapStateToProps,
  mapDispatchToProps
)(RawDashboardMain)
export default Dashboard
