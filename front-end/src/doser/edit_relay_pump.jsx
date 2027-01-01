import React from 'react'
import { ErrorFor, ShowError } from '../utils/validation_helper'
import { Field } from 'formik'
import i18n from 'utils/i18n'
import BooleanSelect from '../ui_components/boolean_select'
import DoseAmountField from './dose_amount_field'
import { Field as FormField, Select } from '../../design-system/ui_kits/reef-pi-app/primitives/Form'

const formGridStyle = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(12rem, 1fr))',
  gap: 'var(--reefpi-space-md)'
}

// A pump with a single speed, switched on for the length of a dose by a relay
// (an outlet). It has no speed or soft start, and does not run continuously.
const EditRelayPump = ({
  values,
  errors,
  touched,
  outlets,
  onBlur,
  handleChange,
  readOnly
}) => {
  return (
    <div style={formGridStyle}>
      <FormField label={i18n.t('outlet')} error={ShowError('outlet', touched, errors) ? <ErrorFor errors={errors} touched={touched} name='outlet' /> : undefined}>
        <Select
          name='outlet'
          data-testid='smoke-doser-outlet'
          disabled={readOnly}
          onChange={handleChange}
          onBlur={onBlur}
          value={values.outlet}
          invalid={ShowError('outlet', touched, errors)}
        >
          <option value='' className='d-none'>-- {i18n.t('select')} --</option>
          {outlets.map(item => (
            <option key={item.id} value={item.id}>{item.name}</option>
          ))}
        </Select>
      </FormField>

      <FormField label={i18n.t('status')} error={ShowError('enable', touched, errors) ? <ErrorFor errors={errors} touched={touched} name='enable' /> : undefined}>
        <Field
          name='enable'
          component={BooleanSelect}
          disabled={readOnly}
          invalid={ShowError('enable', touched, errors)}
        >
          <option value='true'>{i18n.t('enabled')}</option>
          <option value='false'>{i18n.t('disabled')}</option>
        </Field>
      </FormField>

      <DoseAmountField values={values} errors={errors} touched={touched} onBlur={onBlur} handleChange={handleChange} readOnly={readOnly} />
    </div>
  )
}

export default EditRelayPump
