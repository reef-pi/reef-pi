import React from 'react'
import { connect } from 'react-redux'
import i18next from 'i18next'
import ControllerSummary from '../ui_components/controller_summary'
import { ParseTimestamp } from 'utils/timestamp'

const fallback = () => i18next.t('not_configured', { defaultValue: 'Not configured' })

const entryTime = entry => {
  if (typeof entry?.timestamp !== 'string') return null
  const time = ParseTimestamp(entry.timestamp).getTime()
  return Number.isFinite(time) ? time : null
}

const recentEntries = readings => {
  if (!Array.isArray(readings?.historical)) return []
  return readings.historical
    .map((entry, index) => ({ entry: entry || {}, index, time: entryTime(entry) }))
    .sort((left, right) => {
      if (left.time !== null && right.time !== null && left.time !== right.time) return right.time - left.time
      if (left.time !== null && right.time === null) return -1
      if (left.time === null && right.time !== null) return 1
      return left.index - right.index
    })
    .slice(0, 3)
}

const entryValue = (entry, unit) => {
  const parts = [
    entry.timestamp || fallback(),
    `${entry.value ?? fallback()} ${unit || fallback()}`
  ]
  if (typeof entry.comment === 'string' && entry.comment.trim() !== '') {
    parts.push(entry.comment.trim())
  }
  return parts.join(' · ')
}

export function RawJournalSummary ({ journal, readings }) {
  const entries = recentEntries(readings)
  const entryItems = entries.length > 0
    ? entries.map(({ entry }, index) => ({
        label: i18next.t('journal:recent_entry', { number: index + 1, defaultValue: `Entry ${index + 1}` }),
        value: entryValue(entry, journal.unit)
      }))
    : [{ label: i18next.t('journal:no_recent_entries', { defaultValue: 'No recent entries' }), value: null }]

  return (
    <ControllerSummary
      sections={[
        {
          title: i18next.t('journal:details', { defaultValue: 'Details' }),
          items: [
            { label: i18next.t('journal:unit'), value: journal.unit || fallback() },
            { label: i18next.t('journal:description'), value: journal.description || fallback() }
          ]
        },
        {
          title: i18next.t('journal:recent_entries', { defaultValue: 'Recent entries' }),
          items: entryItems
        }
      ]}
    />
  )
}

const mapStateToProps = (state, ownProps) => ({
  readings: state.journal_usage?.[ownProps.journal.id]
})

export default connect(mapStateToProps)(RawJournalSummary)
