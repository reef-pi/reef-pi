import React, { useCallback, useEffect, useState } from 'react'
import PropTypes from 'prop-types'
import { FaEllipsisV } from 'react-icons/fa'
import i18next from 'utils/i18n'
import ToggleSwitch from '../../design-system/ui_kits/reef-pi-app/primitives/ToggleSwitch'
import { Menu } from '../../design-system/ui_kits/reef-pi-app/primitives/Interaction'
import { useEquipmentToggle } from '../../design-system/ui_kits/reef-pi-app/hooks/useEquipmentToggle'
import { controlEquipment, fetchEquipmentState, REPORTED_STATE_POLL_INTERVAL_MS } from './utils'

const outletStyle = {
  color: 'var(--reefpi-color-text-muted)',
  fontSize: '0.8125rem',
  fontFamily: 'var(--reefpi-font-mono)'
}

function commandStateLabel (state, on) {
  if (state === 'pending') return i18next.t('equipment:command_pending', { defaultValue: 'Command pending' })
  if (state === 'error') return i18next.t('equipment:command_failed', { defaultValue: 'Command failed' })
  if (on === true) return i18next.t('equipment:commanded_on', { defaultValue: 'Commanded on' })
  if (on === false) return i18next.t('equipment:commanded_off', { defaultValue: 'Commanded off' })
  return i18next.t('equipment:command_state_unknown', { defaultValue: 'Command state unknown' })
}

// The equipment's state from /api/equipment/{id}/state, read again whenever
// the wanted state changes and every minute, as reef-pi reads devices.
function useEquipmentState (id, on) {
  const [state, setState] = useState(null)
  useEffect(() => {
    let live = true
    const load = () => fetchEquipmentState(id)
      .then(next => { if (live) setState(next) })
      .catch(() => { if (live) setState(null) })
    load()
    const timer = window.setInterval(load, REPORTED_STATE_POLL_INTERVAL_MS)
    return () => {
      live = false
      window.clearInterval(timer)
    }
  }, [id, on])
  return state
}

// The state a device reports when the server says it disagrees with what
// reef-pi last wrote to its outlet, or null. Only a device's own answer can
// disagree; the server decides, since equipment saved by reef-pi 6 may share
// an outlet and the outlet then holds another equipment's state.
export function deviceDisagreement (state) {
  if (!state || state.disagrees !== true || !state.reported) return null
  if (state.reported.state !== 'on' && state.reported.state !== 'off') return null
  return state.reported.state
}

function ReportedState ({ equipment }) {
  const state = deviceDisagreement(useEquipmentState(equipment.id, equipment.on))
  if (!state) return null
  const label = state === 'on'
    ? i18next.t('equipment:device_reports_on', { defaultValue: 'Device reports on' })
    : i18next.t('equipment:device_reports_off', { defaultValue: 'Device reports off' })
  return (
    <span className='reefpi-equipment-reported' role='status' title={label} data-testid={`equipment-reported-${equipment.id}`}>
      {label}
    </span>
  )
}

function PendingToggle ({ equipment, onStateChange }) {
  const send = useCallback(next => {
    const on = next === 'on'
    return controlEquipment(equipment.id, on).then(() => onStateChange(equipment.id, { on }))
  }, [equipment, onStateChange])

  const { mutate, state, retry } = useEquipmentToggle({
    id: equipment.id,
    name: equipment.name,
    send
  })

  return (
    <div className='reefpi-equipment-row__controls'>
      <span className='reefpi-equipment-row__status'>
        <span className='reefpi-equipment-state' role='status' aria-live='polite'>
          {commandStateLabel(state, equipment.on)}
        </span>
        {state === 'idle' || state === 'ok' ? <ReportedState equipment={equipment} /> : null}
      </span>
      <span className='reefpi-equipment-row__switch'>
        <ToggleSwitch
          label={equipment.name}
          state={state === 'idle' || state === 'ok'
            ? (equipment.on === true ? 'on' : 'off')
            : state}
          onRequestChange={next => mutate(next)}
          onRetry={retry}
        />
      </span>
    </div>
  )
}

const ViewEquipment = ({ equipment, outletName, onStateChange, onDelete, onEdit }) => {
  return (
    <div className='reefpi-equipment-row' data-testid={`equipment-row-${equipment.id}`}>
      <div className='reefpi-equipment-row__identity'>
        <span style={{ fontWeight: 600 }}>{equipment.name}</span>
        <small style={outletStyle}>{outletName}</small>
      </div>
      <PendingToggle equipment={equipment} onStateChange={onStateChange} />
      <Menu
        buttonAriaLabel={`${i18next.t('equipment:actions', { defaultValue: 'Equipment actions' })} — ${equipment.name}`}
        buttonLabel={<span aria-hidden='true'><FaEllipsisV /></span>}
        items={[
          { label: i18next.t('edit', { defaultValue: 'Edit' }), onSelect: onEdit },
          { label: i18next.t('delete', { defaultValue: 'Delete' }), onSelect: onDelete }
        ]}
      />
    </div>
  )
}

ViewEquipment.propTypes = {
  equipment: PropTypes.object,
  outletName: PropTypes.string,
  onStateChange: PropTypes.func,
  onDelete: PropTypes.func,
  onEdit: PropTypes.func
}

export default ViewEquipment
