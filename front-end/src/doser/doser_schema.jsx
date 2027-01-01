import * as Yup from 'yup'
import i18n from 'utils/i18n'

const Stepperchema = Yup.object().shape({
  direction_pin: Yup.string(),
  step_pin: Yup.string(),
  ms_pin_a: Yup.string(),
  ms_pin_b: Yup.string(),
  ms_pin_c: Yup.string(),
  spr: Yup.number(),
  delay: Yup.number(),
  vpr: Yup.number(),
  direction: Yup.bool(),
  microstepping: Yup.string()
})

const DoserSchema = Yup.object().shape({
  name: Yup.string()
    .required(i18n.t('validation:name_required')),
  type: Yup.string()
    .required(i18n.t('validation:selection_required')),
  jack: Yup.string(),
  outlet: Yup.string()
    .when('type', {
      is: 'relay',
      then: schema => schema.required(i18n.t('validation:selection_required'))
    }),
  pin: Yup.string(),
  stepper: Stepperchema,
  enable: Yup.bool()
    .required(i18n.t('validation:selection_required')),
  continuous: Yup.bool(),
  volume: Yup.number()
    .typeError(i18n.t('validation:number_required'))
    .when('type', {
      is: 'stepper',
      then: schema => schema.required(i18n.t('validation:number_required')).min(1, i18n.t('validation:integer_min_required'))
    }),
  soft_start: Yup.number()
    .typeError(i18n.t('validation:number_required'))
    .min(0, i18n.t('validation:integer_min_required')),
  duration: Yup.number()
    .typeError(i18n.t('validation:number_required'))
    .when(['type', 'continuous'], {
      is: (type, continuous) => type !== 'stepper' && continuous === false,
      then: schema => schema.min(1, i18n.t('validation:integer_min_required'))
    }),
  speed: Yup.number()
    .typeError(i18n.t('validation:number_required'))
    .when('type', {
      // A relay pump runs at its one speed: the field is not shown for it.
      is: type => type !== 'stepper' && type !== 'relay',
      then: schema => schema.integer(i18n.t('validation:speed_percent_required')).min(1, i18n.t('validation:speed_percent_required')).max(100, i18n.t('validation:speed_percent_required'))
    }),
  month: Yup.string()
    .when('continuous', { is: false, then: schema => schema.required(i18n.t('validation:cron_required')) }),
  week: Yup.string()
    .when('continuous', { is: false, then: schema => schema.required(i18n.t('validation:cron_required')) }),
  day: Yup.string()
    .when('continuous', { is: false, then: schema => schema.required(i18n.t('validation:cron_required')) }),
  hour: Yup.string()
    .when('continuous', { is: false, then: schema => schema.required(i18n.t('validation:cron_required')) }),
  minute: Yup.string()
    .when('continuous', { is: false, then: schema => schema.required(i18n.t('validation:cron_required')) }),
  second: Yup.string()
    .when('continuous', { is: false, then: schema => schema.required(i18n.t('validation:cron_nojoker_required')) })
})

export default DoserSchema
