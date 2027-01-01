import React from 'react'
import PropTypes from 'prop-types'
import { confirm } from 'utils/confirm'
import { showUpdateSuccessful } from 'utils/alert'
import i18n from 'utils/i18n'
import DriverForm from './driver_form'
import { FaEllipsisV } from 'react-icons/fa'
import { Menu } from '../../design-system/ui_kits/reef-pi-app/primitives/Interaction'
import { ListItem } from '../../design-system/ui_kits/reef-pi-app/primitives/List'

export default class Driver extends React.Component {
  constructor (props) {
    super(props)

    this.state = {
      lbl: i18n.t('edit')
    }
    this.handleSave = this.handleSave.bind(this)
    this.handleEdit = this.handleEdit.bind(this)
    this.handleCancel = this.handleCancel.bind(this)
    this.editUI = this.editUI.bind(this)
    this.ui = this.ui.bind(this)
    this.handleRemove = this.handleRemove.bind(this)
  }

  handleRemove (driver) {
    const dependencies = this.props.dependencies || []
    const message = (
      <div>
        <p>
          {i18n.t('configuration:drivers:warn_delete', { name: driver.name })}
        </p>
        {dependencies.length > 0 && (
          <div className='reefpi-driver-dependencies'>
            <strong>{i18n.t('configuration:drivers:used_by', { defaultValue: 'Used by' })}</strong>
            <ul>{dependencies.map(item => <li key={item.kind + item.name}>{item.kind}: {item.name}</li>)}</ul>
          </div>
        )}
      </div>
    )
    confirm(i18n.t('configuration:drivers:title_delete', { name: driver.name }), { description: message, destructive: true }).then(
      function () {
        this.props.remove(driver.id)
      }.bind(this)
    )
  }

  handleEdit () {
    if (this.props.read_only !== true) {
      if (!this.state.edit) {
        this.setState({
          edit: true,
          lbl: i18n.t('save')
        })
      }
    }
  }

  handleCancel () {
    this.setState({ edit: false, lbl: i18n.t('edit') })
  }

  handleSave (values, { setErrors }) {
    const payload =
    {
      id: this.props.driver.id,
      name: values.name,
      config: values.config,
      type: values.type
    }

    this.props.validate(payload)
      .then(response => {
        if (response.status === 400) {
          response.json().then(data => {
            const config = {}
            Object.keys(data).forEach(item => {
              if (item.startsWith('config.')) {
                config[item.replace('config.', '')] = data[item]
              }
            })
            data.config = config
            setErrors(data)
          })
        } else {
          this.props.update(this.props.driver.id, payload)
          this.setState({
            edit: false,
            lbl: i18n.t('edit')
          })
        }
      })
  }

  editUI () {
    return (
      <DriverForm
        data={this.props.driver}
        mode='edit'
        onSubmit={this.handleSave}
        onCancel={this.handleCancel}
        driverOptions={this.props.driverOptions}
      />
    )
  }

  // The type is the title of the group the row sits in, so the row shows
  // only the name and what depends on the driver.
  ui () {
    const count = (this.props.dependencies || []).length
    return (
      <div className='reefpi-driver-summary'>
        <strong>{this.props.driver.name}</strong>
        <small>
          {count > 0
            ? i18n.t('configuration:drivers:connector_count', {
              count,
              defaultValue_one: '{{count}} dependent connector',
              defaultValue_other: '{{count}} dependent connectors'
            })
            : i18n.t('configuration:drivers:no_connectors', { defaultValue: 'No dependent connectors' })}
        </small>
      </div>
    )
  }

  render () {
    const actions = this.props.read_only === true || this.state.edit
      ? null
      : (
        <Menu
          buttonAriaLabel={i18n.t('configuration:drivers:actions', { defaultValue: 'Driver actions' })}
          buttonLabel={<span aria-hidden='true'><FaEllipsisV /></span>}
          items={[
            { label: i18n.t('edit'), onSelect: this.handleEdit },
            {
              label: i18n.t('configuration:drivers:provision'),
              onSelect: () => {
                this.props.provision(this.props.driver.id)
                showUpdateSuccessful()
              }
            },
            { label: i18n.t('delete'), onSelect: () => this.handleRemove(this.props.driver) }
          ]}
        />
        )

    return (
      <ListItem action={actions} footer={this.state.edit ? this.editUI() : null}>
        {this.state.edit ? null : this.ui()}
      </ListItem>
    )
  }
}

Driver.propTypes = {
  driver: PropTypes.object,
  remove: PropTypes.func.isRequired,
  update: PropTypes.func.isRequired,
  provision: PropTypes.func.isRequired,
  driverOptions: PropTypes.object,
  dependencies: PropTypes.array
}
