import i18next from 'i18next'

export function historyStatus (probe, readings, error) {
  if (error === 'missing') return i18next.t('ph:missing', { defaultValue: 'No stored history found.' })
  if (error) return i18next.t('ph:unavailable', { defaultValue: 'History unavailable. Check the connection.' })
  if (!readings) return i18next.t('ph:loading', { defaultValue: 'Loading pH history…' })
  if (!probe.enable) return i18next.t('ph:inactive', { defaultValue: 'Sampling disabled. No readings in this period.' })
  return i18next.t('ph:no_samples', { defaultValue: 'No readings in this period.' })
}
