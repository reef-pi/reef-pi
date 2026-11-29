import React from 'react'
import ViewInstance from './view_instance'
import InstanceForm from './instance_form'
import i18next from 'i18next'
import { confirm } from 'utils/confirm'
import { ListItem } from '../../design-system/ui_kits/reef-pi-app/primitives/List'

export default class Instance extends React.Component {
  constructor (props) {
    super(props)
    this.state = {
      readOnly: true
    }

    this.handleToggleEdit = this.handleToggleEdit.bind(this)
    this.handleDelete = this.handleDelete.bind(this)
    this.handleSubmit = this.handleSubmit.bind(this)
    this.handleUpdate = this.handleUpdate.bind(this)
    this.handleCancel = this.handleCancel.bind(this)
  }

  handleToggleEdit (e) {
    e.stopPropagation()
    this.setState({ readOnly: false })
  }

  handleSubmit (values) {
    const id = values.id

    const payload = {
      name: values.name,
      address: values.address,
      user: 'reef-pi',
      password: 'reef-pi'
    }

    this.props.update(id, payload).then(() => {
      this.setState({ readOnly: true })
    })
  }

  handleDelete (e) {
    e.stopPropagation()
    const message = (
      <div>
        <p>
          {i18next.t('instances:warn_delete', { name: this.props.instance.name })}
        </p>
      </div>
    )
    confirm(i18next.t('delete'), { description: message }).then(
      function () {
        this.props.delete(this.props.instance.id)
      }.bind(this)
    )
  }

  handleUpdate () {
    this.props.update()
  }

  handleCancel () {
    this.setState({ readOnly: true })
  }

  render () {
    return (
      <ListItem>
        {this.state.readOnly === true
          ? <ViewInstance instance={this.props.instance} onEdit={this.handleToggleEdit} onDelete={this.handleDelete} onStateChange={this.handleUpdate} />
          : <InstanceForm instance={this.props.instance} actionLabel={i18next.t('save')} onSubmit={this.handleSubmit} onUpdate={this.handleUpdate} onCancel={this.handleCancel} />}
      </ListItem>
    )
  }
}
