import React from 'react'
import { ErrorFor, ShowError } from '../utils/validation_helper'
import i18n from 'utils/i18n'
import { Field as FormField, Input } from '../../design-system/ui_kits/reef-pi-app/primitives/Form'

// How much one scheduled dose gives: a volume once the pump has a calibrated
// rate, a run time in seconds until then. Shared by the DC motor and relay pumps,
// which the controller both run for a length of time.
const DoseAmountField = ({ values, errors, touched, onBlur, handleChange, readOnly }) => {
  if (values.volume_per_second > 0) {
    return (
      <FormField label={i18n.t('doser:volume_ml')} error={ShowError('volume', touched, errors) ? <ErrorFor errors={errors} touched={touched} name='volume' /> : undefined}>
        <div style={{ display: 'inline-flex', gap: 'var(--reefpi-space-xs)', alignItems: 'center' }}>
          <Input
            name='volume'
            readOnly={readOnly}
            type='number'
            onChange={handleChange}
            onBlur={onBlur}
            value={values.volume}
            invalid={ShowError('volume', touched, errors)}
          />
          <span>mL</span>
        </div>
        <small style={{ color: 'var(--reefpi-color-text-muted)', fontSize: '0.75rem' }}>
          {i18n.t('doser:calibration:rate')}: {parseFloat(values.volume_per_second).toFixed(3)} mL/s
        </small>
      </FormField>
    )
  }
  return (
    <FormField id='doser-duration' label={i18n.t('doser:duration')} error={ShowError('duration', touched, errors) ? <ErrorFor errors={errors} touched={touched} name='duration' /> : undefined}>
      <div style={{ display: 'inline-flex', gap: 'var(--reefpi-space-xs)', alignItems: 'center' }}>
        <Input
          id='doser-duration'
          name='duration'
          data-testid='smoke-doser-duration'
          readOnly={readOnly}
          type='number'
          onChange={handleChange}
          onBlur={onBlur}
          value={values.duration}
          invalid={ShowError('duration', touched, errors)}
        />
        <span>{i18n.t('second_s')}</span>
      </div>
    </FormField>
  )
}

export default DoseAmountField
