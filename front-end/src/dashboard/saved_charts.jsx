import React from 'react'
import HealthChart from 'health_chart'
import LightChart from 'lighting/charts/generic'
import TemperatureChart from 'temperature/readings_chart'
import TemperatureControlChart from 'temperature/control_chart'
import PhChart from 'ph/chart'
import PhControlChart from 'ph/control_chart'
import AtoChart from 'ato/chart'
import DoserChart from 'doser/chart'
import JournalChart from 'journal/chart'
import EquipmentChart from 'equipment/chart'
import EquipmentPanel from 'equipment/ctrl_panel'
import ErrorBoundary from '../ui_components/error_boundary'
import StatPanel from './stat_panel'
import ChartEmpty from 'ui_components/chart_empty'
import i18next from 'i18next'

// Cell types that point at one item, the list it lives in, and what to
// call it when it's gone (#3615).
const itemCells = {
  lights: { list: 'lights', kind: () => i18next.t('dashboard:missing_light', { defaultValue: 'Light' }) },
  temp_current: { list: 'tcs', kind: () => i18next.t('dashboard:missing_temperature', { defaultValue: 'Temperature' }) },
  temp_historical: { list: 'tcs', kind: () => i18next.t('dashboard:missing_temperature', { defaultValue: 'Temperature' }) },
  ph_current: { list: 'phprobes', kind: () => i18next.t('dashboard:missing_ph', { defaultValue: 'pH probe' }) },
  ph_historical: { list: 'phprobes', kind: () => i18next.t('dashboard:missing_ph', { defaultValue: 'pH probe' }) },
  ph_usage: { list: 'phprobes', kind: () => i18next.t('dashboard:missing_ph', { defaultValue: 'pH probe' }) },
  ato: { list: 'atos', kind: () => i18next.t('dashboard:missing_ato', { defaultValue: 'ATO' }) },
  doser: { list: 'dosers', kind: () => i18next.t('dashboard:missing_doser', { defaultValue: 'Doser' }) },
  journal: { list: 'journals', kind: () => i18next.t('dashboard:missing_journal', { defaultValue: 'Journal' }) }
}

// Once its list has loaded, a cell whose item was deleted says so, instead
// of drawing an empty frame.
function missingItem (cell, inventory) {
  const spec = itemCells[cell?.type]
  if (!spec || !inventory?.loaded?.[spec.list]) return null
  const items = inventory[spec.list] || []
  if (items.some(item => String(item.id) === String(cell.id))) return null
  return (
    <ChartEmpty title={spec.kind()}>
      {i18next.t('dashboard:missing_item', { defaultValue: 'This item no longer exists. Edit the dashboard to pick another one.' })}
    </ChartEmpty>
  )
}

function chartFor (cell, size, stats, inventory) {
  const missing = missingItem(cell, inventory)
  if (missing) return missing
  const id = cell?.id
  switch (cell?.type) {
    case 'stat':
      return <StatPanel sourceId={id} snapshot={stats.snapshots[id]} now={stats.now} />
    case 'health':
      return <HealthChart {...size} trend={id === 'historical' ? 'historical' : 'current'} />
    case 'lights':
      return <LightChart {...size} light_id={id} />
    case 'temp_current':
      return <TemperatureChart {...size} sensor_id={id} />
    case 'temp_historical':
      return <TemperatureControlChart {...size} sensor_id={id} />
    case 'ph_current':
    case 'ph_historical':
      return <PhChart {...size} probe_id={id} type={cell.type === 'ph_current' ? 'current' : 'historical'} />
    case 'ph_usage':
      return <PhControlChart {...size} probe_id={id} type='historical' />
    case 'ato':
      return <AtoChart {...size} ato_id={id} />
    case 'doser':
      return <DoserChart {...size} doser_id={id} />
    case 'journal':
      return <JournalChart {...size} journal_id={id} />
    case 'equipment_barchart':
      return <EquipmentChart {...size} />
    case 'equipment_ctrlpanel':
      return <EquipmentPanel {...size} />
    default:
      return null
  }
}

// Every dashboard cell sits in a frame, so cells don't run together (#3592).
// A stat panel draws its own frame.
function Frame ({ type, children }) {
  if (type === 'stat') return children
  return <section className='reefpi-dashboard-cell' data-testid='dashboard-cell'>{children}</section>
}

export default function SavedCharts ({ config, stats = { snapshots: {}, now: 0 }, inventory }) {
  if (!Array.isArray(config?.grid_details)) return null
  const size = { width: config.width || 500, height: config.height || 300 }
  return config.grid_details.slice(0, config.row).map((row, i) => {
    if (!Array.isArray(row)) return null
    const charts = row.slice(0, config.column).map(cell => chartFor(cell, size, stats, inventory))
    if (!charts.some(Boolean)) return null
    return (
      <div key={i} style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--reefpi-space-md)' }}>
        {charts.map((chart, j) => (
          <div key={j} style={{ flex: `1 1 ${size.width}px`, minWidth: 0, maxWidth: '100%' }}>
            {chart && (
              <Frame type={row[j].type}>
                <ErrorBoundary key={row[j].type + ':' + row[j].id}>{chart}</ErrorBoundary>
              </Frame>
            )}
          </div>
        ))}
      </div>
    )
  })
}
