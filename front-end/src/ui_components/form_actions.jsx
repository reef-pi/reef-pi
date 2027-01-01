import React from 'react'
import PropTypes from 'prop-types'
import i18n from 'utils/i18n'
import Button from '../../design-system/ui_kits/reef-pi-app/primitives/Button'

// The foot of every create and edit form: a row under a divider, Cancel
// (when the form has its own) then a filled Save at the right end. A create
// form leaves out onCancel: the page's Add toggle above it is the Cancel.
// Children sit at the left end (Equipment's Delete).
export default function FormActions ({
  onCancel,
  cancelTestId,
  onSubmit,
  submitId,
  submitTestId,
  disabled,
  children
}) {
  return (
    <div className='reefpi-form-footer'>
      {children && <div className='reefpi-form-footer__start'>{children}</div>}
      {onCancel && (
        <Button type='button' name='cancel' variant='secondary' data-testid={cancelTestId} onClick={onCancel}>
          {i18n.t('cancel')}
        </Button>
      )}
      <Button
        type={onSubmit ? 'button' : 'submit'}
        variant='primary'
        id={submitId}
        data-testid={submitTestId}
        disabled={disabled}
        onClick={onSubmit}
      >
        {i18n.t('save')}
      </Button>
    </div>
  )
}

FormActions.propTypes = {
  onCancel: PropTypes.func,
  cancelTestId: PropTypes.string,
  onSubmit: PropTypes.func,
  submitId: PropTypes.string,
  submitTestId: PropTypes.string,
  disabled: PropTypes.bool,
  children: PropTypes.node
}
