import React, { useEffect } from 'react'
import { shallowEqual, useDispatch, useSelector } from 'react-redux'
import { useSearchParams } from 'react-router-dom'
import { FaArrowLeft, FaGear } from 'react-icons/fa6'
import { fetchDashboard } from 'redux/actions/dashboard'
import i18n from 'utils/i18n'
import Button from '../../design-system/ui_kits/reef-pi-app/primitives/Button'
import Config from './config'
import SavedCharts from './saved_charts'
import useStats from './use_stats'

export function DashboardAction () {
  const [params, setParams] = useSearchParams()
  const editing = params.get('edit') === 'dashboard'
  const label = i18n.t(editing ? 'dashboard:back_to_dashboard' : 'configure')
  const Icon = editing ? FaArrowLeft : FaGear

  return (
    <Button
      variant='secondary'
      iconOnly
      icon={<Icon aria-hidden='true' />}
      aria-label={label}
      title={label}
      id='configure-dashboard'
      data-testid='smoke-dashboard-configure'
      onClick={() => {
        const next = new URLSearchParams(params)
        if (editing) next.delete('edit')
        else next.set('edit', 'dashboard')
        setParams(next, { replace: true })
      }}
    />
  )
}

const inventoryOf = state => ({
  loaded: state.loaded,
  lights: state.lights,
  tcs: state.tcs,
  phprobes: state.phprobes,
  atos: state.atos,
  dosers: state.dosers,
  journals: state.journals
})

function DashboardGrid () {
  const dispatch = useDispatch()
  const config = useSelector(state => state.dashboard)
  const stats = useStats(config)
  const inventory = useSelector(inventoryOf, shallowEqual)
  useEffect(() => { dispatch(fetchDashboard()) }, [dispatch])

  return (
    <section aria-label={i18n.t('capabilities:dashboard')} data-testid='smoke-dashboard-v2' style={{ display: 'grid', gap: 'var(--reefpi-space-md)', gridTemplateColumns: 'minmax(0, 1fr)' }}>
      <SavedCharts config={config} stats={stats} inventory={inventory} />
    </section>
  )
}

export default function Dashboard () {
  const [params] = useSearchParams()
  return params.get('edit') === 'dashboard' ? <Config /> : <DashboardGrid />
}
