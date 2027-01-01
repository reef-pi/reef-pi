import React from 'react'
import { createJournal } from 'redux/actions/journal'
import JournalForm from './form'
import { connect } from 'react-redux'
import AddBar from '../ui_components/add_bar'

export class RawNewJournal extends React.Component {
  constructor (props) {
    super(props)
    this.state = {
      name: '',
      description: '',
      unit: '',
      add: Boolean(props.initiallyExpanded)
    }
    this.handleSubmit = this.handleSubmit.bind(this)
    this.handleToggle = this.handleToggle.bind(this)
    this.ui = this.ui.bind(this)
  }

  handleToggle () {
    this.setState({
      add: !this.state.add,
      name: '',
      description: '',
      unit: ''
    })
  }

  ui () {
    if (!this.state.add) {
      return
    }
    return (
      <JournalForm
        onSubmit={this.handleSubmit}
        onCancel={this.handleToggle}
      />
    )
  }

  handleSubmit (values) {
    const payload = {
      name: values.name,
      description: values.description,
      unit: values.unit
    }
    this.props.createJournal(payload)
    this.handleToggle()
  }

  render () {
    return (
      <AddBar id='add_new_journal' testId='smoke-journal-add-toggle' open={this.state.add} onClick={this.handleToggle} form={this.ui()} />
    )
  }
}

const mapDispatchToProps = (dispatch) => {
  return {
    createJournal: (a) => dispatch(createJournal(a))
  }
}

const New = connect(null, mapDispatchToProps)(RawNewJournal)
export default New
