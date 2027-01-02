import React, { Children, cloneElement, isValidElement } from 'react'
import i18next from 'i18next'
import { FaAngleDown, FaAngleUp, FaEdit, FaEllipsisV, FaTrashAlt } from 'react-icons/fa'
import PropTypes from 'prop-types'
import ToggleSwitch from '../../design-system/ui_kits/reef-pi-app/primitives/ToggleSwitch'
import { ListItem } from '../../design-system/ui_kits/reef-pi-app/primitives/List'
import Button from '../../design-system/ui_kits/reef-pi-app/primitives/Button'
import { Menu } from '../../design-system/ui_kits/reef-pi-app/primitives/Interaction'

class Collapsible extends React.Component {
  constructor (props) {
    super(props)

    this.handleEdit = this.handleEdit.bind(this)
    this.handleDelete = this.handleDelete.bind(this)
  }

  componentDidUpdate (previousProps) {
    if (!this.restoreEditFocus || previousProps.readOnly || !this.props.readOnly) return
    this.restoreEditFocus = false
    document.getElementById(this.editTriggerId())?.focus()
  }

  regionId () {
    return 'collapsible-body-' + this.props.name
  }

  editTriggerId () {
    return (this.props.overflowActions ? 'actions-' : 'edit-') + this.props.name
  }

  handleEdit (e) {
    e.stopPropagation()
    this.props.onEdit(this.props.name)
  }

  handleDelete (e) {
    e.stopPropagation()
    this.props.onDelete(this.props.item)
  }

  render () {
    const { expanded, onToggle, onToggleState, enabled, name, children, readOnly, disableEdit } = this.props

    const editButton = (
      <Button
        variant='ghost'
        onClick={this.handleEdit}
        disabled={disableEdit}
        id={'edit-' + name}
        icon={<FaEdit />}
        iconOnly
        aria-label='Edit'
        title='Edit'
      />
    )
    // Callers pass either just the form, or a read-only view followed by the form. Only the last
    // element (the form) receives readOnly/onSubmit; anything before it is rendered as given.
    const elements = Children.toArray(children).filter(isValidElement)
    const form = elements[elements.length - 1]
    const handleSubmit = (values) => {
      this.props.onSubmit(this.props.name)
      form.props.onSubmit(values)
    }
    const handleCancel = () => {
      this.restoreEditFocus = true
      this.props.onCancel?.(this.props.name)
      form.props.onCancel?.()
    }
    let toggleStateButton = ''
    if (onToggleState) {
      toggleStateButton = (
        <ToggleSwitch
          label={this.props.switchLabel}
          state={enabled ? 'on' : 'off'}
          onRequestChange={() => onToggleState()}
        />
      )
    }

    const overflowMenu = (
      <Menu
        buttonAriaLabel={this.props.actionsLabel || 'Controller actions'}
        buttonId={this.editTriggerId()}
        buttonLabel={<span aria-hidden='true'><FaEllipsisV /></span>}
        items={[
          { label: i18next.t('edit'), onSelect: this.handleEdit },
          ...(this.props.menuItems || []),
          { label: i18next.t('delete'), onSelect: this.handleDelete }
        ]}
      />
    )
    const trailing = this.props.separateEdit && !readOnly
      ? null
      : (
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 'var(--reefpi-space-xxs)', alignItems: 'center' }}>
          {this.props.buttons}
          {readOnly ? toggleStateButton : null}
          {this.props.overflowActions && readOnly
            ? overflowMenu
            : (
              <>
                {readOnly ? editButton : null}
                <Button
                  variant='ghost'
                  onClick={this.handleDelete}
                  id={'delete-' + name}
                  icon={<FaTrashAlt />}
                  iconOnly
                  aria-label='Delete'
                  title='Delete'
                />
              </>
              )}
        </div>
        )

    const visibleElements = this.props.separateEdit
      ? (readOnly ? elements.slice(0, -1) : [form])
      : elements

    return (
      <ListItem
        data-controller-row={this.props.separateEdit ? 'true' : undefined}
        trailing={trailing}
        footer={expanded
          ? (
            <div id={this.regionId()}>
              {visibleElements.map(element => (
                element === form
                  ? cloneElement(element, { readOnly, onCancel: handleCancel, onSubmit: handleSubmit })
                  : element
              ))}
            </div>
            )
          : null}
      >
        <button
          type='button'
          className='collapsible-title'
          aria-expanded={expanded ? 'true' : 'false'}
          aria-controls={expanded ? this.regionId() : undefined}
          style={{ display: 'flex', alignItems: 'center', gap: 'var(--reefpi-space-xs)', cursor: 'pointer', minWidth: 0, minHeight: 'var(--reefpi-tap-target-min)', width: '100%', padding: 0, margin: 0, border: 0, background: 'none', color: 'inherit', font: 'inherit', textAlign: 'left' }}
          onClick={() => onToggle(name)}
        >
          <span aria-hidden='true' style={{ display: 'inline-flex', color: 'var(--reefpi-color-text-muted)' }}>
            {expanded ? <FaAngleUp /> : <FaAngleDown />}
          </span>
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 600 }}>{this.props.title}</span>
        </button>
      </ListItem>
    )
  }
}

Collapsible.propTypes = {
  name: PropTypes.string.isRequired,
  title: PropTypes.node,
  expanded: PropTypes.bool,
  enabled: PropTypes.bool,
  readOnly: PropTypes.bool,
  disableEdit: PropTypes.bool,
  separateEdit: PropTypes.bool,
  overflowActions: PropTypes.bool,
  // Extra overflow-menu actions, shown between Edit and Delete: [{ label, onSelect }].
  menuItems: PropTypes.arrayOf(PropTypes.shape({ label: PropTypes.node, onSelect: PropTypes.func })),
  switchLabel: PropTypes.string,
  actionsLabel: PropTypes.string,
  onToggle: PropTypes.func,
  onDelete: PropTypes.func,
  onEdit: PropTypes.func,
  onCancel: PropTypes.func,
  onSubmit: PropTypes.func,
  onToggleState: PropTypes.func,
  children: PropTypes.node.isRequired
}

export default Collapsible
