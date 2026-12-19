import { fetchEquipment } from '../redux/actions/equipment'
import { EQUIPMENT_POLL_INTERVAL_MS } from './utils'

// A chart, a control panel and the simulator can observe the same Redux store.
// Only change the timer when the fastest requested cadence changes.
const polls = new WeakMap()

export function watchEquipment (dispatch, interval = EQUIPMENT_POLL_INTERVAL_MS) {
  const poll = polls.get(dispatch) || { subscribers: new Set() }
  const subscriber = { interval }
  poll.subscribers.add(subscriber)
  polls.set(dispatch, poll)

  function schedule () {
    const next = Math.min(...Array.from(poll.subscribers, item => item.interval))
    if (poll.interval === next) return
    window.clearInterval(poll.timer)
    poll.interval = next
    if (poll.subscribers.size === 0) {
      polls.delete(dispatch)
      return
    }
    poll.timer = window.setInterval(() => dispatch(fetchEquipment()), next)
  }

  schedule()
  return () => {
    if (poll.subscribers.delete(subscriber)) schedule()
  }
}
