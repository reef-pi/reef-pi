import * as Yup from 'yup'
import i18next from 'i18next'
import { teleTimeToISO } from 'utils/timestamp'

const EntrySchema = Yup.object().shape({
  value: Yup.number()
    .required(i18next.t('validation:entry_required')),
  comment: Yup.string(),
  timestamp: Yup.string()
    // The form shows times as "Jan-02-15:04, 2006"; entryPayload turns them into RFC 3339 for the API.
    .required(i18next.t('validation:date_required'))
    .test('teletime', i18next.t('validation:date_required'), v => v === undefined || teleTimeToISO(v) !== null)
})

export default EntrySchema
