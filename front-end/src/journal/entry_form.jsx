import EditEntry from './edit_entry'
import EntrySchema from './entry_schema'
import { withFormik } from 'formik'
import { teleTimeToISO } from 'utils/timestamp'

const months = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec'
]

export const mapEntryPropsToValues = props => {
  let data = props.data

  const today = new Date()
  // teletime format: Jan-02-15:04, 2006
  let dateStr = months[today.getMonth()] + '-'
  dateStr += today.getDate().toString().padStart(2, '0') + '-'
  dateStr += today.getHours().toString().padStart(2, '0') + ':'
  dateStr += today.getMinutes().toString().padStart(2, '0') + ', '
  dateStr += today.getFullYear()

  if (data === undefined) {
    data = {
      value: '',
      comment: '',
      timestamp: dateStr
    }
  }
  const values = {
    value: data.value || '',
    comment: data.comment || '',
    timestamp: data.timestamp || dateStr
  }
  return values
}

// The record API wants a number and an RFC 3339 time, not the form's text.
export const entryPayload = values => {
  const payload = { value: Number(values.value), comment: values.comment || '' }
  const timestamp = teleTimeToISO(values.timestamp)
  if (timestamp) payload.timestamp = timestamp
  return payload
}

export const submitEntryForm = (values, props) => {
  props.onSubmit(entryPayload(values))
}

const EntryForm = withFormik({
  displayName: 'EntryForm',
  mapPropsToValues: mapEntryPropsToValues,
  validationSchema: EntrySchema,
  handleSubmit: (values, { props }) => {
    submitEntryForm(values, props)
  }
})(EditEntry)

export default EntryForm
