import React from 'react'
import ComponentSelector from './component_selector'
import { buildTypeMap, buildCells } from './types'
import i18next from 'i18next'
import { Menu } from '../../design-system/ui_kits/reef-pi-app/primitives/Interaction'
import { Field, Select } from '../../design-system/ui_kits/reef-pi-app/primitives/Form'

export const numColsToColSize = (numCols) => {
  /*
  Given a number of columns, returns the largest column span (out of a 12-column
  grid) that fits all columns on one row

  i.e. 1->12, 2->6, 3->4, 4->3, 5->2, 6->2, 7->1, 8->1, 9->1, 10->1, 11->1, 12->1
  */
  let colSize = 1
  if (numCols <= 12) { colSize = Math.floor(12 / numCols) }
  return colSize
}

// props: rows, columns, hook, cells, tcs, atos
export default class Grid extends React.Component {
  constructor (props) {
    super(props)
    this.state = {
      cells: buildCells(props.rows, props.columns, props.cells)
    }
    this.setType = this.setType.bind(this)
    this.setID = this.setID.bind(this)
    this.cellUI = this.cellUI.bind(this)
    this.menuItem = this.menuItem.bind(this)
    this.menuItems = this.menuItems.bind(this)
  }

  get types () {
    return buildTypeMap(this.props)
  }

  cellUI (i, j, cell) {
    const types = this.types
    let label = types.blank_panel.label
    let options = types.blank_panel.options
    let id = 'current'
    if (cell === undefined) {
      cell = { type: 'blank_panel', id: 'none' }
    }

    if (types[cell.type] !== undefined) {
      label = types[cell.type].label
      options = types[cell.type].options
      id = cell.id
    }

    return (
      <div className='grid-cell-wrap' style={{ flex: '1 1 0', minWidth: 0 }} key={'chart-type-' + i + '-' + j}>
        <div className='grid-cell'>
          <div style={{ marginBottom: 'var(--reefpi-space-xs)' }}>
            <Menu
              buttonLabel={label}
              items={this.menuItems(i, j)}
            />
          </div>
          <div style={{ marginTop: 'var(--reefpi-space-xs)' }}>
            {cell.type === 'stat'
              ? (
                <Field id={`stat-source-${i}-${j}`} label={i18next.t('dashboard:stat_source', { defaultValue: 'Stat source' })}>
                  <Select id={`stat-source-${i}-${j}`} value={id} onChange={event => this.setID(i, j)(event.target.value)}>
                    <option value='none'>{i18next.t('dashboard:stat_choose', { defaultValue: 'Choose a source' })}</option>
                    {id !== 'none' && !options.some(option => option.id === id) && (
                      <option value={id}>{i18next.t('dashboard:stat_missing', { defaultValue: 'Source unavailable' })}</option>
                    )}
                    {options.map(option => <option key={option.id} value={option.id}>{option.name}</option>)}
                  </Select>
                </Field>)
              : <ComponentSelector components={options} hook={this.setID(i, j)} selector_id={`component-${i}-${j}`} current_id={id} />}
          </div>
        </div>
      </div>
    )
  }

  setID (i, j) {
    return (function (id) {
      const cells = this.state.cells.slice()
      const row = cells[i] ? cells[i].slice() : []
      const cell = row[j] ? { ...row[j] } : {}
      cell.id = id
      row[j] = cell
      cells[i] = row
      this.setState({ cells })
      this.props.hook(cells)
    }.bind(this))
  }

  setType (i, j, type) {
    return (function () {
      const cells = this.state.cells.slice()
      const row = cells[i] ? cells[i].slice() : []
      const cell = row[j] ? { ...row[j] } : {}
      if (cell.type !== type && (cell.type === 'stat' || type === 'stat')) cell.id = 'none'
      cell.type = type
      row[j] = cell
      cells[i] = row
      this.setState({ cells })
      this.props.hook(cells)
    }.bind(this))
  }

  menuItem (type, active, i, j) {
    if (type === undefined) {
      return null
    }
    const label = type.label || '-'
    return {
      label,
      onSelect: this.setType(i, j, type.name)
    }
  }

  menuItems (i, j) {
    const types = this.types
    return ['stat', 'ato', 'equipment_barchart', 'equipment_ctrlpanel', 'health', 'lights',
      'ph_current', 'ph_historical', 'ph_usage', 'temp_current', 'temp_historical', 'doser', 'journal', 'blank_panel']
      .map(type => this.menuItem(types[type], false, i, j)).filter(Boolean)
  }

  render () {
    const cells = buildCells(this.props.rows, this.props.columns, this.state.cells)
    let i, j
    const rows = []
    for (i = 0; i < this.props.rows; i++) {
      const columns = []
      for (j = 0; j < this.props.columns; j++) {
        const cell = cells[i][j]
        columns.push(this.cellUI(i, j, cell))
      }
      rows.push(
        <div className='grid-level' style={{ display: 'flex', gap: 'var(--reefpi-space-sm)', flexWrap: 'wrap' }} key={'chart-row-' + i}>
          <label style={{ display: 'block' }}>Row {i + 1}</label>
          {columns}
        </div>
      )
    }
    return (
      <div className='reef-pi-grid' style={{ width: '100%' }}>
        <label> {i18next.t('charts')} </label>
        {rows}
      </div>
    )
  }
}
