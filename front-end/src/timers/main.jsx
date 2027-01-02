import React from 'react'
import { confirm } from 'utils/confirm'
import { updateTimer, fetchTimers, createTimer, deleteTimer } from 'redux/actions/timer'
import { connect } from 'react-redux'
import TimerForm from './timer_form'
import EmptyState, { TimerIcon } from '../../design-system/ui_kits/reef-pi-app/shell/EmptyState'
import Collapsible from '../ui_components/collapsible'
import CollapsibleList from '../ui_components/collapsible_list'
import { SortByName } from 'utils/sort_by_name'
import i18n from 'utils/i18n'
import { List } from '../../design-system/ui_kits/reef-pi-app/primitives/List'
import AddBar from '../ui_components/add_bar'
import TimerSummary from './timer_summary'
import { describeSchedule } from 'utils/schedule_text'

export class RawTimersMain extends React.Component {
  constructor (props) {
    super(props)
    this.state = {
      addTimer: false
    }
    this.timerList = this.timerList.bind(this)
    this.handleRemoveTimer = this.handleRemoveTimer.bind(this)
    this.handleUpdateTimer = this.handleUpdateTimer.bind(this)
    this.handleSubmit = this.handleSubmit.bind(this)
    this.handleToggleAddTimerDiv = this.handleToggleAddTimerDiv.bind(this)
  }

  componentDidMount () {
    this.props.fetch()
  }

  timerList () {
    return this.props.timers.slice().sort((a, b) => SortByName(a, b))
      .map(timer => {
        const handleToggleState = () => {
          timer.enable = !timer.enable
          this.props.update(timer.id, timer)
        }
        return (
          <Collapsible
            key={'panel-timer-' + timer.id}
            name={'panel-timer-' + timer.id}
            item={timer}
            onToggleState={handleToggleState}
            enabled={timer.enable}
            title={(
              <span className='reefpi-controller-title'>
                <span>{timer.name}</span>
                <span className='reefpi-controller-title__state'>{i18n.t(timer.enable ? 'enabled' : 'disabled')}</span>
                <span className='reefpi-controller-title__summary'>{describeSchedule(timer)}</span>
              </span>
            )}
            onDelete={this.handleRemoveTimer}
            separateEdit
            overflowActions
            switchLabel={timer.name}
            actionsLabel={i18n.t('timers:actions', { name: timer.name, defaultValue: `Actions for ${timer.name}` })}
          >
            <TimerSummary
              timer={timer}
              equipment={this.props.equipment}
              macros={this.props.macros}
              atos={this.props.atos}
              phprobes={this.props.phprobes}
              tcs={this.props.tcs}
              dosers={this.props.dosers}
              lights={this.props.lights}
            />
            <TimerForm
              onSubmit={this.handleUpdateTimer}
              equipment={this.props.equipment}
              macros={this.props.macros}
              key={Number(timer.id)}
              timer={timer}
            />
          </Collapsible>
        )
      })
  }

  handleRemoveTimer (timer) {
    const message = (
      <div>
        <p>
          {i18n.t('timers:warn_delete', { name: timer.name })}
        </p>
      </div>
    )

    confirm(i18n.t('timers:title_delete', { name: timer.name }), { description: message, destructive: true }).then(
      function () {
        this.props.delete(timer.id)
      }.bind(this)
    )
  }

  valuesToTimer (values) {
    const target = values.target
    if (target.duration !== undefined) {
      target.duration = parseInt(target.duration)
    }
    const timer = {
      name: values.name,
      type: values.type,
      month: values.month,
      week: values.week,
      day: values.day,
      hour: values.hour,
      minute: values.minute,
      second: values.second,
      enable: values.enable,
      target
    }
    return timer
  }

  handleUpdateTimer (values) {
    const payload = this.valuesToTimer(values)
    this.props.update(values.id, payload)
  }

  handleSubmit (values) {
    const payload = this.valuesToTimer(values)
    this.props.create(payload)
    this.handleToggleAddTimerDiv()
  }

  handleToggleAddTimerDiv () {
    this.setState({
      addTimer: !this.state.addTimer
    })
  }

  render () {
    let nT = null
    if (this.state.addTimer) {
      nT = <TimerForm equipment={this.props.equipment} onSubmit={this.handleSubmit} onCancel={this.handleToggleAddTimerDiv} macros={this.props.macros} />
    }
    if (this.props.timers.length === 0 && !this.state.addTimer) {
      return (
        <EmptyState
          icon={<TimerIcon />}
          title={i18n.t('timers:empty_title', { defaultValue: 'No timers yet' })}
          body={i18n.t('timers:empty_body', { defaultValue: 'Schedule equipment on/off events by creating a timer.' })}
          action={{ label: i18n.t('timers:add_timer', { defaultValue: 'Add timer' }), onClick: this.handleToggleAddTimerDiv, testId: 'smoke-timer-add-toggle' }}
        />
      )
    }

    return (
      <div className='reefpi-core-page'>
        <AddBar id='add_timer' testId='smoke-timer-add-toggle' open={this.state.addTimer} onClick={this.handleToggleAddTimerDiv} form={nT} />
        <List>
          <CollapsibleList>{this.timerList()}</CollapsibleList>
        </List>
      </div>
    )
  }
}

const mapStateToProps = state => {
  return {
    timers: state.timers,
    equipment: state.equipment,
    macros: state.macros,
    atos: state.atos,
    phprobes: state.phprobes,
    tcs: state.tcs,
    dosers: state.dosers,
    lights: state.lights
  }
}

const mapDispatchToProps = dispatch => {
  return {
    fetch: () => dispatch(fetchTimers()),
    create: t => dispatch(createTimer(t)),
    delete: id => dispatch(deleteTimer(id)),
    update: (id, t) => dispatch(updateTimer(id, t))
  }
}

const Timers = connect(
  mapStateToProps,
  mapDispatchToProps
)(RawTimersMain)
export default Timers
