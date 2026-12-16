import React from 'react'
import { Dialog } from '../../design-system/ui_kits/reef-pi-app/primitives/Interaction'
import Button from '../../design-system/ui_kits/reef-pi-app/primitives/Button'
import { Field as FormField, Input } from '../../design-system/ui_kits/reef-pi-app/primitives/Form'
import i18n from 'utils/i18n'
import * as Yup from 'yup'
import { ErrorMessage, ShowError } from '../utils/validation_helper'
import { withFormik, Field as FormikField } from 'formik'

export class CalibrationForm extends React.Component {
  constructor (props) {
    super(props)
    this.state = { observed: null }

    this.handleCancel = this.handleCancel.bind(this)
  }

  componentDidMount () {
    this.timer = setInterval(async () => {
      if (this.pending) return
      this.pending = true
      try {
        const action = await this.props.readProbe(this.props.probe.id)
        if (this.timer != null) this.setState({ observed: action?.payload?.reading })
      } catch {
        if (this.timer != null) this.setState({ observed: null })
      } finally {
        this.pending = false
      }
    }, 500)
  }

  componentWillUnmount () {
    window.clearInterval(this.timer)
    this.timer = null
  }

  handleCancel () {
    this.props.cancel()
  }

  render () {
    const unit = this.props.probe.fahrenheit ? '°F' : '°C'
    const { observed } = this.state
    const ready = Number.isFinite(observed) && observed === this.props.currentReading[this.props.probe.id]
    const submit = event => {
      if (ready) return this.props.handleSubmit(event)
      event.preventDefault()
    }
    return (
      <Dialog
        open
        onClose={this.handleCancel}
        title={`${i18n.t('temperature:calibrate')}: ${this.props.probe.name}`}
        actions={
          <div style={{ display: 'flex', gap: 'var(--reefpi-space-sm)' }}>
            <Button
              data-action='abort'
              type='button'
              variant='secondary'
              onClick={this.handleCancel}
            >
              {i18n.t('cancel')}
            </Button>
            <Button
              data-action='confirm'
              type='submit'
              variant='primary'
              disabled={!ready}
              onClick={submit}
            >
              {i18n.t('apply')}
            </Button>
          </div>
        }
      >
        <form onSubmit={submit}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--reefpi-space-md)' }}>
            <FormField
              label={`${i18n.t('temperature:calibration:set_temperature')} (${unit})`}
              error={ShowError('value', this.props.touched, this.props.errors) ? ErrorMessage(this.props.errors, 'value') : undefined}
            >
              <FormikField name='value'>
                {({ field }) => (
                  <Input
                    {...field}
                    type='number'
                    step='any'
                    invalid={ShowError('value', this.props.touched, this.props.errors)}
                  />
                )}
              </FormikField>
            </FormField>
            <div>
              <div style={{ fontSize: '0.875rem', fontWeight: 600, marginBottom: 'var(--reefpi-space-xxs)' }}>
                {i18n.t('temperature:current_reading')}
              </div>
              <div>{ready ? `${observed} ${unit}` : '—'}</div>
            </div>
          </div>
        </form>
      </Dialog>
    )
  }
}

const CalibrateSchema = Yup.object().shape({
  value: Yup.number()
    .required(i18n.t('validation:number_required'))
})

export const mapCalibrationPropsToValues = props => {
  return {
    value: props.defaultValue === '' || props.defaultValue == null ? (props.currentReading[props.probe.id] ?? '') : props.defaultValue
  }
}

export const submitCalibrationForm = (values, props) => {
  props.onSubmit(props.probe, parseFloat(values.value))
}

const CalibrationModal = withFormik({
  displayName: 'CalibrateForm',
  mapPropsToValues: mapCalibrationPropsToValues,
  validationSchema: CalibrateSchema,
  handleSubmit: (values, { props }) => {
    submitCalibrationForm(values, props)
  }
})(CalibrationForm)

export default CalibrationModal
