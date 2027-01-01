import React from 'react'
import PropTypes from 'prop-types'
import AddToggle from './add_toggle'

// The create action of a capability page: an AddToggle at the right end of
// the page toolbar, above the list, and the new-item form in a card right
// under it. Every list page puts Add here, so it stays in reach however long
// the list is. While the form is open the toggle is hidden: the form's own
// Cancel, next to Save, closes it. Children go to the toolbar's left
// (Equipment's sort select) and stay.
export default function AddBar ({ open, onClick, id, testId, label, form, children }) {
  const showForm = open && form
  return (
    <>
      {(!showForm || children) && (
        <div className='reefpi-page-toolbar'>
          {children}
          {!showForm && <AddToggle id={id} testId={testId} label={label} open={false} onClick={onClick} />}
        </div>
      )}
      {showForm ? <section className='reefpi-section-card'>{form}</section> : null}
    </>
  )
}

AddBar.propTypes = {
  open: PropTypes.bool,
  onClick: PropTypes.func.isRequired,
  id: PropTypes.string,
  testId: PropTypes.string,
  label: PropTypes.node,
  form: PropTypes.node,
  children: PropTypes.node
}
