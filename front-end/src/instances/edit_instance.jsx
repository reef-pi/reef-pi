import React from 'react'
import PropTypes from 'prop-types'
import { ShowError } from '../utils/validation_helper'
import { showError, showUpdateSuccessful } from 'utils/alert'
import i18next from 'i18next'
import Button from '../../design-system/ui_kits/reef-pi-app/primitives/Button'
import { Field as FormField, Input } from '../../design-system/ui_kits/reef-pi-app/primitives/Form'

const EditInstance = ({
  values,
  errors,
  touched,
  actionLabel,
  handleBlur,
  submitForm,
  onCancel,
  handleChange,
  isValid,
  dirty
}) => {
  const handleSubmit = (event) => {
    event.preventDefault()
    if (dirty === false || isValid === true) {
      submitForm()
      showUpdateSuccessful()
    } else {
      submitForm() // Calling submit form in order to show validation errors
      showError(i18next.t('validation:error'))
    }
  }

  return (
    <form className='reefpi-instance-form' onSubmit={handleSubmit}>
      <div className='reefpi-instance-form__grid'>
        <FormField label={i18next.t('name')} error={ShowError('name', touched, errors) ? errors.name : undefined}>
          <Input
            type='text'
            name='name'
            onChange={handleChange}
            onBlur={handleBlur}
            invalid={ShowError('name', touched, errors)}
            value={values.name}
          />
        </FormField>
        <FormField label={i18next.t('address')} error={ShowError('address', touched, errors) ? errors.address : undefined}>
          <Input
            type='text'
            name='address'
            onChange={handleChange}
            onBlur={handleBlur}
            invalid={ShowError('address', touched, errors)}
            value={values.address}
          />
        </FormField>
      </div>
      <div className='reefpi-instance-form__grid'>
        <FormField label={i18next.t('user')} error={ShowError('user', touched, errors) ? errors.user : undefined}>
          <Input
            type='text'
            name='user'
            onChange={handleChange}
            onBlur={handleBlur}
            invalid={ShowError('user', touched, errors)}
            value={values.user}
          />
        </FormField>
        <FormField label={i18next.t('password')} error={ShowError('password', touched, errors) ? errors.password : undefined}>
          <Input
            type='password'
            name='password'
            onChange={handleChange}
            onBlur={handleBlur}
            invalid={ShowError('password', touched, errors)}
            value={values.password}
          />
        </FormField>
      </div>
      <div className='reefpi-form-actions'>
        {onCancel && (
          <Button type='button' variant='secondary' onClick={onCancel}>
            {i18next.t('cancel')}
          </Button>
        )}
        <Button
          type='submit'
          variant={dirty ? 'primary' : 'secondary'}
        >
          {actionLabel}
        </Button>
      </div>
    </form>
  )
}

EditInstance.propTypes = {
  actionLabel: PropTypes.string.isRequired,
  values: PropTypes.object.isRequired,
  errors: PropTypes.object,
  touched: PropTypes.object,
  handleBlur: PropTypes.func.isRequired,
  submitForm: PropTypes.func.isRequired,
  onDelete: PropTypes.func,
  onCancel: PropTypes.func,
  handleChange: PropTypes.func
}

export default EditInstance
