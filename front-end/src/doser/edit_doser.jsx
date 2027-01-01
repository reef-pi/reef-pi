import React from 'react'
import FocusFirstError from '../ui_components/focus_first_error'
import PropTypes from 'prop-types'
import { ErrorFor, ShowError } from '../utils/validation_helper'
import i18next from 'i18next'
import { showError, showUpdateSuccessful } from 'utils/alert'
import Cron from '../ui_components/cron'
import EditStepper from './edit_stepper'
import EditDcPump from './edit_dcpump'
import EditRelayPump from './edit_relay_pump'
import { Field as FormField, Input, Select } from '../../design-system/ui_kits/reef-pi-app/primitives/Form'
import FormActions from '../ui_components/form_actions'

const formGridStyle = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(12rem, 1fr))',
  gap: 'var(--reefpi-space-md)'
}

const EditDoser = ({
  values,
  errors,
  touched,
  doser,
  jacks,
  outlets,
  submitForm,
  isValid,
  handleBlur,
  handleChange,
  setFieldValue,
  dirty,
  readOnly,
  onCancel
}) => {
  const handleSubmit = event => {
    event.preventDefault()
    if (dirty === false || isValid === true) {
      submitForm()
      showUpdateSuccessful()
    } else {
      submitForm()
      showError(i18next.t('validation:error'))
    }
  }

  // A relay pump can not run continuously: clear the DC motor's checkbox, or the
  // schedule stays hidden behind a setting the relay form does not show.
  const typeChanged = e => {
    if (e.target.value === 'relay') {
      setFieldValue('continuous', false, false)
      setFieldValue('soft_start', 0, false)
    }
    handleChange(e)
  }

  const driverUI = () => {
    if (values.type === 'relay') {
      return (
        <EditRelayPump
          values={values}
          readOnly={readOnly}
          errors={errors}
          touched={touched}
          outlets={outlets}
          onBlur={handleBlur}
          handleChange={handleChange}
        />
      )
    }
    if (values.type === 'stepper') {
      return (
        <EditStepper
          values={values}
          readOnly={readOnly}
          errors={errors}
          touched={touched}
          outlets={outlets}
          isValid={isValid}
          onBlur={handleBlur}
          handleChange={handleChange}
          setFieldValue={setFieldValue}
          dirty={dirty}
        />
      )
    } else {
      return (
        <EditDcPump
          values={values}
          readOnly={readOnly}
          errors={errors}
          touched={touched}
          jacks={jacks}
          isValid={isValid}
          onBlur={handleBlur}
          handleChange={handleChange}
          setFieldValue={setFieldValue}
          dirty={dirty}
        />
      )
    }
  }

  return (
    <form className='reefpi-controller-form' onSubmit={handleSubmit}>
      <FocusFirstError />
      <div style={formGridStyle}>
        <FormField label={i18next.t('name')} error={ShowError('name', touched, errors) ? <ErrorFor errors={errors} touched={touched} name='name' /> : undefined}>
          <Input
            name='name'
            data-testid='smoke-doser-name'
            disabled={readOnly}
            onChange={handleChange}
            onBlur={handleBlur}
            value={values.name}
            invalid={ShowError('name', touched, errors)}
          />
        </FormField>

        <FormField label={i18next.t('doser:volume')} error={ShowError('volume', touched, errors) ? <ErrorFor errors={errors} touched={touched} name='volume' /> : undefined}>
          <Input
            name='volume'
            data-testid='smoke-doser-volume'
            readOnly={readOnly}
            type='number'
            onChange={handleChange}
            onBlur={handleBlur}
            value={values.volume}
            invalid={ShowError('volume', touched, errors)}
          />
        </FormField>

        <FormField label={i18next.t('doser:type')} error={ShowError('type', touched, errors) ? <ErrorFor errors={errors} touched={touched} name='type' /> : undefined}>
          <Select
            name='type'
            data-testid='smoke-doser-type'
            disabled={readOnly}
            onChange={typeChanged}
            onBlur={handleBlur}
            value={values.type}
            invalid={ShowError('type', touched, errors)}
          >
            <option value='dcpump' key='dcpump'> DC motor </option>
            <option value='stepper' key='stepper'> Stepper</option>
            <option value='relay' key='relay'>{i18next.t('doser:type_relay', { defaultValue: 'Relay' })}</option>
          </Select>
        </FormField>
      </div>

      {driverUI()}

      {!values.continuous && (
        <div style={{ marginTop: 'var(--reefpi-space-sm)' }}>
          <div>
            <label>{i18next.t('schedule')}</label>
          </div>
          <Cron
            values={values}
            touched={touched}
            errors={errors}
            readOnly={readOnly}
            handleChange={handleChange}
            handleBlur={handleBlur}
          />
        </div>
      )}

      {!readOnly && (
        <FormActions onCancel={onCancel} cancelTestId='doser-cancel' submitTestId='smoke-doser-submit' disabled={readOnly} />
      )}
    </form>
  )
}

EditDoser.propTypes = {
  values: PropTypes.object.isRequired,
  errors: PropTypes.object,
  touched: PropTypes.object,
  handleBlur: PropTypes.func.isRequired,
  submitForm: PropTypes.func.isRequired,
  onDelete: PropTypes.func,
  onCancel: PropTypes.func,
  handleChange: PropTypes.func
}

export default EditDoser
