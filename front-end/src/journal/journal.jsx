import React, { useState } from 'react'
import JournalSummary from './journal_summary'
import EntryForm from './entry_form'
import Chart from './chart'
import i18next from 'i18next'
import { FaPlus, FaXmark } from 'react-icons/fa6'
import { fetchJournalUsage, recordJournal } from 'redux/actions/journal'
import { useDispatch } from 'react-redux'
import Button from '../../design-system/ui_kits/reef-pi-app/primitives/Button'
import { List, ListItem } from '../../design-system/ui_kits/reef-pi-app/primitives/List'

const Journal = (props) => {
  const [addEntry, setAddEntry] = useState(false)
  const dispatch = useDispatch()

  const toggle = () => {
    setAddEntry(!addEntry)
  }

  const handleRecord = (payload) => {
    dispatch(recordJournal(props.config.id, payload))
    dispatch(fetchJournalUsage(props.config.id))
    toggle()
  }

  let newEntry = <div />
  if (addEntry) {
    newEntry = (
      <EntryForm
        onSubmit={handleRecord}
        readOnly={props.readOnly}
        expanded={props.expanded}
      />
    )
  }

  return (
    <List>
      <ListItem>
        <JournalSummary journal={props.config} />
        <Chart journal_id={props.config.id} width={500} height={300} />
      </ListItem>
      <ListItem>
        <Button
          id='add_entry'
          type='button'
          variant={addEntry ? 'secondary' : 'primary'}
          aria-expanded={addEntry}
          icon={addEntry ? <FaXmark /> : <FaPlus />}
          onClick={toggle}
        >
          {addEntry ? i18next.t('cancel') : i18next.t('journal:add_entry')}
        </Button>
        {newEntry}
      </ListItem>
    </List>
  )
}

export default Journal
