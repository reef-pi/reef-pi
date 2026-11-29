import React from 'react'
import PropTypes from 'prop-types'
import i18next from 'i18next'
import { FaEllipsisV } from 'react-icons/fa'
import { Menu } from '../../design-system/ui_kits/reef-pi-app/primitives/Interaction'

const ViewInstance = ({ instance, onDelete, onEdit }) => {
  return (
    <div className='reefpi-instance-summary'>
      <div className='reefpi-instance-summary__identity'>
        <strong>{instance.name}</strong>
        <span>{instance.address}</span>
      </div>
      <Menu
        buttonAriaLabel={i18next.t('instances:actions', { defaultValue: 'Instance actions' })}
        buttonLabel={<span aria-hidden='true'><FaEllipsisV /></span>}
        items={[
          { label: i18next.t('edit'), onSelect: onEdit },
          { label: i18next.t('delete'), onSelect: onDelete }
        ]}
      />
    </div>
  )
}

ViewInstance.propTypes = {
  instance: PropTypes.object,
  onStateChange: PropTypes.func,
  onDelete: PropTypes.func,
  onEdit: PropTypes.func
}

export default ViewInstance
