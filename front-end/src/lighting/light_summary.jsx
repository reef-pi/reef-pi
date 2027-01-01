import React, { useEffect } from 'react'
import PropTypes from 'prop-types'
import i18n from 'utils/i18n'
import ControllerSummary from '../ui_components/controller_summary'

const notConfigured = () => i18n.t('not_configured', { defaultValue: 'Not configured' })

const nameOf = (id, items = []) => {
  if (id === undefined || id === null || id === '') return notConfigured()
  return items.find(item => item.id === id)?.name || id
}

const present = value => value !== undefined && value !== null && value !== ''

const profileLabel = type => {
  if (!type) return notConfigured()
  const fallback = `${type.charAt(0).toUpperCase()}${type.slice(1)}`
  return i18n.t(`lighting:profile_${type}`, { defaultValue: fallback })
}

const modeLabel = mode => {
  if (!mode) return notConfigured()
  const fallback = `${mode.charAt(0).toUpperCase()}${mode.slice(1)}`
  return i18n.t(`lighting:mode_${mode}`, { defaultValue: fallback })
}

const channelPin = ([key, channel = {}]) => present(channel.pin) ? channel.pin : key

const compareChannels = (left, right) => {
  const leftPin = Number(channelPin(left))
  const rightPin = Number(channelPin(right))
  if (!Number.isNaN(leftPin) && !Number.isNaN(rightPin)) return leftPin - rightPin
  return String(channelPin(left)).localeCompare(String(channelPin(right)))
}

// Each channel's current level, rounded, for a collapsed row (#3612):
// "55 %" for one channel, "Blue 55 % · White 20 %" for several. A
// scheduled channel's level comes from its usage; a manual one's is its
// setting. Nothing while the light is disabled or no level is known yet.
export function lightLevels (light, usage) {
  if (!isEnabledLight(light)) return ''
  const latest = usage?.current?.at(-1)?.channels
  const channels = Object.entries(light.channels || {}).sort(compareChannels)
  const levels = channels.map(([key, channel = {}]) => {
    const current = channel.manual === false ? latest?.[channel.name] : channel.value
    if (!present(current) || !Number.isFinite(Number(current))) return null
    return { name: channel.name || key, level: `${Math.round(Number(current))} %` }
  }).filter(Boolean)
  if (levels.length === 1 && channels.length === 1) return levels[0].level
  return levels.map(({ name, level }) => `${name} ${level}`).join(' · ')
}

const isEnabledLight = light => light.enable === true || light.enable === 'true'

export default function LightSummary ({ light, jacks, mode, children, usage, fetchUsage }) {
  useEffect(() => {
    if (!light.enable || mode === 'manual' || !fetchUsage) return
    const refresh = () => fetchUsage(light.id)
    refresh()
    const timer = setInterval(refresh, 15000)
    return () => clearInterval(timer)
  }, [light.id, light.enable, mode, fetchUsage])

  const latest = usage?.current?.at(-1)?.channels
  const channels = Object.entries(light.channels || {}).sort(compareChannels)
  const channelItems = channels.length
    ? channels.map(([key, channel = {}], index) => {
      const pin = channelPin([key, channel])
      const name = channel.name || `${i18n.t('lighting:channel', { defaultValue: 'Light channel' })} ${index + 1}`
      const values = [profileLabel(channel.profile?.type)]
      // Scheduled channels persist their manual setting, not the live output.
      const current = channel.manual === false ? latest?.[channel.name] : channel.value
      if (light.enable !== false && present(current)) values.push(`${i18n.t('lighting:current_intensity', { defaultValue: 'Current' })} ${Number(Number(current).toFixed(2))}%`)
      const configured = channel.profile?.type === 'fixed' ? channel.profile?.config?.value : undefined
      if (present(configured)) values.push(`${i18n.t('lighting:configured_intensity', { defaultValue: 'Configured' })} ${configured}%`)
      return {
        label: `${name} · ${i18n.t('lighting:pin', { defaultValue: 'Pin' })} ${pin}`,
        value: values.join(' · ')
      }
    })
    : [{ label: i18n.t('lighting:channels_summary', { defaultValue: 'Channels' }), value: i18n.t('none', { defaultValue: 'None' }) }]

  return (
    <>
      <ControllerSummary
        sections={[
          {
            title: i18n.t('lighting:fixture_summary', { defaultValue: 'Fixture' }),
            items: [
              { label: i18n.t('lighting:jack', { defaultValue: 'Jack' }), value: nameOf(light.jack, jacks) },
              { label: i18n.t('lighting:control_mode', { defaultValue: 'Control mode' }), value: modeLabel(mode) }
            ]
          },
          {
            title: i18n.t('lighting:channels_summary', { defaultValue: 'Channels' }),
            items: channelItems
          }
        ]}
      />
      {children}
    </>
  )
}

LightSummary.propTypes = {
  light: PropTypes.object.isRequired,
  jacks: PropTypes.array,
  mode: PropTypes.oneOf(['auto', 'manual', 'mixed']).isRequired,
  usage: PropTypes.object,
  fetchUsage: PropTypes.func,
  children: PropTypes.node
}
