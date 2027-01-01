import React from 'react'
import FocusFirstError from '../ui_components/focus_first_error'
import Button from '../../design-system/ui_kits/reef-pi-app/primitives/Button'
import PropTypes from 'prop-types'
import { ErrorFor, ShowError } from '../utils/validation_helper'
import { showError, showUpdateSuccessful } from 'utils/alert'
import { Field as FormField, Input, Select } from '../../design-system/ui_kits/reef-pi-app/primitives/Form'
import i18n from 'utils/i18n'

const EditDriver = ({
  values,
  errors,
  touched,
  submitForm,
  handleChange,
  handleBlur,
  setValues,
  mode,
  isValid,
  dirty,
  readOnly,
  driverOptions,
  onCancel
}) => {
  const handleSubmit = event => {
    event.preventDefault()
    if (dirty === false || isValid === true) {
      submitForm()
      showUpdateSuccessful()
    } else {
      submitForm() // Calling submit form in order to show validation errors
      showError(i18n.t('validation:error'))
    }
  }

  const driverTypeChangeHandler = (e) => {
    const type = e.target.value
    const config = {}
    driverOptions[type].forEach(item => {
      config[item.name.toLowerCase()] = item.default.toString()
    })
    if (setValues) {
      setValues({ ...values, type, config })
      return
    }
    handleChange(e)
  }

  const driverConfig = () => {
    const selectedType = driverOptions[values.type]
    if (selectedType == null) { return null }
    const params = []

    selectedType.slice().sort((a, b) => parseInt(a.order) - parseInt(b.order))
      .forEach((item) => {
        const fieldName = 'config.' + item.name.toLowerCase()
        const hasError = ShowError(fieldName, touched, errors)
        const param = (
          <div className='reefpi-driver-field' key={item.name}>
            <label htmlFor={fieldName}>{item.name}</label>
            <Input
              name={fieldName}
              disabled={readOnly}
              type={item.type === 4 ? 'checkbox' : 'text'}
              placeholder={item.default.toString()}
              invalid={!!hasError}
              value={values.config ? (values.config[item.name.toLowerCase()] || '') : ''}
              onChange={handleChange}
              onBlur={handleBlur}
            />
            <ErrorFor errors={errors} touched={touched} name={fieldName} />
          </div>
        )
        params.push(param)
      })

    if (readOnly) return null
    return (
      <div className='reefpi-driver-form-grid'>
        {params}
      </div>
    )
  }

  const typeOptions = () => {
    return Object.keys(driverOptions).map(item => {
      return (
        <option key={item} value={item}>
          {item}
        </option>
      )
    })
  }

  return (
    <form onSubmit={handleSubmit}>
      <FocusFirstError />
      {!readOnly && (
        <div className='reefpi-driver-form-grid'>
          <FormField label={i18n.t('name')}>
            <Input
              name='name'
              data-testid='smoke-driver-name'
              disabled={readOnly}
              invalid={!!ShowError('name', touched, errors)}
              value={values.name || ''}
              onChange={handleChange}
              onBlur={handleBlur}
            />
            <ErrorFor errors={errors} touched={touched} name='name' />
          </FormField>
          <FormField label={i18n.t('configuration:drivers:type')}>
            <Select
              name='type'
              data-testid='smoke-driver-type'
              onChange={driverTypeChangeHandler}
              disabled={mode === 'edit' || readOnly}
              invalid={!!ShowError('type', touched, errors)}
              value={values.type}
            >
              <option value=''>
                -- {i18n.t('select')} --
              </option>
              {typeOptions()}
            </Select>
            <ErrorFor errors={errors} touched={touched} name='type' />
          </FormField>
        </div>
      )}
      {driverConfig()}
      {!readOnly && (
        <div className='reefpi-form-actions'>
          {onCancel && (
            <Button type='button' variant='secondary' onClick={onCancel}>
              {i18n.t('cancel')}
            </Button>
          )}
          <Button
            type='submit'
            data-testid='smoke-driver-submit'
            variant={dirty ? 'primary' : 'secondary'}
            disabled={readOnly}
          >
            {i18n.t('save')}
          </Button>
        </div>
      )}
    </form>
  )
}

EditDriver.propTypes = {
  values: PropTypes.object.isRequired,
  errors: PropTypes.object,
  touched: PropTypes.object,
  handleBlur: PropTypes.func.isRequired,
  submitForm: PropTypes.func.isRequired,
  onDelete: PropTypes.func,
  handleChange: PropTypes.func,
  setValues: PropTypes.func,
  driverOptions: PropTypes.object,
  onCancel: PropTypes.func
}

export default EditDriver
