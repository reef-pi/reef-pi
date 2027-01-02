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
    this.state = { observed: null, attempted: false }

    this.handleCancel = this.handleCancel.bind(this)
  }

  componentDidMount () {
    this.timer = setInterval(async () => {
      if (this.pending || this.props.isSubmitting) return
      const generation = this.generation
      this.pending = true
      try {
        const action = await this.props.readProbe(this.props.probe.id)
        if (this.timer != null && generation === this.generation) {
          const reading = action?.payload?.reading
          this.setState({ observed: reading, attempted: true })
          this.fillEmptyValue(reading)
        }
      } catch {
        if (this.timer != null) this.setState({ observed: null, attempted: true })
      } finally {
        this.pending = false
      }
    }, 500)
  }

  // The field starts empty rather than with the list's older reading
  // (#3622). The first fresh reading fills it, unless the user typed first.
  fillEmptyValue (reading) {
    if (this.filled || !Number.isFinite(reading)) return
    this.filled = true
    const { values, touched, setFieldValue } = this.props
    if (setFieldValue && (values?.value === '' || values?.value == null) && !touched?.value) setFieldValue('value', reading)
  }

  componentDidUpdate (previous) {
    if (!previous.isSubmitting && this.props.isSubmitting) {
      // Discard reads started before the save, even if they complete after it.
      this.generation = (this.generation || 0) + 1
      this.setState({ observed: null })
    }
  }

  componentWillUnmount () {
    window.clearInterval(this.timer)
    this.timer = null
  }

  // "Reading…" until the first fresh reading arrives, which takes a
  // couple of seconds on a Pi Zero (#3622).
  readingText (ready, observed, attempted, unit) {
    if (ready) return `${observed} ${unit}`
    if (!attempted || this.props.isSubmitting || Number.isFinite(observed)) return i18n.t('temperature:calibration:reading', { defaultValue: 'Reading…' })
    return i18n.t('temperature:calibration:no_reading', { defaultValue: 'No reading. Check the sensor.' })
  }

  handleCancel () {
    if (!this.props.isSubmitting) this.props.cancel()
  }

  render () {
    const unit = this.props.probe.fahrenheit ? '°F' : '°C'
    const { observed, attempted } = this.state
    const ready = !this.props.isSubmitting && Number.isFinite(observed) && observed === this.props.currentReading[this.props.probe.id]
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
              disabled={this.props.isSubmitting}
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
              {this.props.isSubmitting ? i18n.t('temperature:saving', { defaultValue: 'Saving…' }) : i18n.t('apply')}
            </Button>
          </div>
        }
      >
        <form onSubmit={submit}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--reefpi-space-md)' }}>
            <FormikField name='value'>
              {({ field }) => (
                <FormField
                  label={`${i18n.t('temperature:calibration:set_temperature')} (${unit})`}
                  error={ShowError('value', this.props.touched, this.props.errors) ? ErrorMessage(this.props.errors, 'value') : undefined}
                >
                  <Input
                    {...field}
                    type='number'
                    disabled={this.props.isSubmitting}
                    step='any'
                    invalid={ShowError('value', this.props.touched, this.props.errors)}
                  />
                </FormField>
              )}
            </FormikField>
            <div>
              <div style={{ fontSize: '0.875rem', fontWeight: 600, marginBottom: 'var(--reefpi-space-xxs)' }}>
                {i18n.t('temperature:current_reading')}
              </div>
              <div role='status'>{this.readingText(ready, observed, attempted, unit)}</div>
            </div>
          </div>
          {this.props.status === 'failed' && (
            <p role='alert'>{i18n.t('temperature:save_failed', { defaultValue: 'Calibration not saved. Wait for a fresh reading and try again.' })}</p>
          )}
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
    value: props.defaultValue === '' || props.defaultValue == null ? '' : props.defaultValue
  }
}

export const submitCalibrationForm = (values, props) => {
  return props.onSubmit(props.probe, parseFloat(values.value))
}

const CalibrationModal = withFormik({
  displayName: 'CalibrateForm',
  mapPropsToValues: mapCalibrationPropsToValues,
  validationSchema: CalibrateSchema,
  handleSubmit: async (values, { props, setStatus }) => {
    setStatus(undefined)
    if (!await submitCalibrationForm(values, props)) setStatus('failed')
  }
})(CalibrationForm)

export default CalibrationModal
