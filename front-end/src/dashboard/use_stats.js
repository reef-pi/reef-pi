import { useEffect, useState } from 'react'
import { readStat, statPollPeriod, visibleStatSources } from './stat_data'

export default function useStats (config) {
  const key = JSON.stringify(visibleStatSources(config))
  const [batch, setBatch] = useState(null)
  const [now, setNow] = useState(Date.now)

  useEffect(() => {
    const sources = JSON.parse(key)
    if (!sources.length) return
    let stopped = false
    const clock = setInterval(() => setNow(Date.now()), 5000)
    const stop = sources.map(source => {
      let next
      let controller
      let last
      const poll = async () => {
        controller = new AbortController()
        const deadline = setTimeout(() => controller.abort(), 10000)
        const snapshot = await readStat(source, controller.signal)
        clearTimeout(deadline)
        if (stopped) return
        if (snapshot.state === 'ready') last = snapshot
        if (snapshot.state === 'unconfigured') last = undefined
        setBatch(previous => ({
          key,
          data: {
            ...(previous?.key === key ? previous.data : {}),
            [source]: snapshot.state === 'failed' ? { ...snapshot, last } : snapshot
          }
        }))
        next = setTimeout(poll, statPollPeriod(source))
      }
      poll()
      return () => {
        clearTimeout(next)
        controller.abort()
      }
    })
    return () => {
      stopped = true
      clearInterval(clock)
      stop.forEach(cancel => cancel())
    }
  }, [key])

  return { snapshots: batch?.key === key ? batch.data : {}, now }
}
