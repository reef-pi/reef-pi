import EditDoser from './edit_doser'
import DoserSchema from './doser_schema'
import { withFormik } from 'formik'

export const mapDoserPropsToValues = props => {
  let data = props.doser
  if (data === undefined) {
    data = {
      regiment: {
        schedule: {}
      }
    }
  }

  return {
    id: data.id || '',
    name: data.name || '',
    jack: data.jack || '',
    outlet: data.outlet || '',
    pin: data.pin === undefined ? '' : data.pin,
    enable: data.regiment.enable === undefined ? true : data.regiment.enable,
    continuous: data.regiment.continuous || false,
    soft_start: data.regiment.soft_start || 0,
    duration: data.regiment.duration || 0,
    volume: data.regiment.volume || 0,
    // A new DC pump starts at full speed: 0 % is outside the 1–100 range the schema accepts.
    speed: data.regiment.speed === undefined ? 100 : data.regiment.speed,
    volume_per_second: data.regiment.volume_per_second || 0,
    month: data.regiment.schedule.month || '*',
    week: data.regiment.schedule.week || '*',
    day: data.regiment.schedule.day || '*',
    hour: data.regiment.schedule.hour || '0',
    minute: data.regiment.schedule.minute || '0',
    second: data.regiment.schedule.second || '0',
    // The controller runs any type other than 'stepper' as a DC pump, so an unset type is one;
    // starting from 'dcpump' keeps the form state in step with what the Type select shows.
    type: data.type || 'dcpump',
    stepper: data.stepper || {}
  }
}

export const submitDoserForm = (values, props) => {
  props.onSubmit(values)
}

const DoserForm = withFormik({
  displayName: 'DoserForm',
  mapPropsToValues: mapDoserPropsToValues,
  validationSchema: DoserSchema,
  handleSubmit: (values, { props }) => {
    submitDoserForm(values, props)
  }
})(EditDoser)

export default DoserForm
