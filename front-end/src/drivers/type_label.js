// Readable names for the driver type ids the controller registers
// (controller/device_manager/drivers/factories.go). These are product and
// chip names, so they are not translated. A type without a name here shows
// its id.
const typeLabels = {
  ads1015: 'ADS1015 analog input',
  ads1115: 'ADS1115 analog input',
  'dli-wpsp': 'DLI Web Power Switch',
  ds18b20: 'DS18B20 temperature probe',
  esp32: 'ESP32',
  esphome: 'ESPHome',
  'file-analog': 'File (analog)',
  'file-digital': 'File (digital)',
  'flow-meter': 'Flow meter',
  hs103: 'TP-Link HS103',
  hs110: 'TP-Link HS110',
  hs300: 'TP-Link HS300',
  hs303: 'TP-Link HS303',
  pca9685: 'PCA9685 PWM board',
  'ph-board': 'pH board',
  'ph-ezo': 'Atlas Scientific EZO pH',
  'pico-board': 'Pico board',
  rpi: 'Raspberry Pi',
  shelly1: 'Shelly 1',
  'shelly2.5': 'Shelly 2.5',
  sht31d: 'SHT31-D temperature and humidity',
  'tasmota-http': 'Tasmota (HTTP)',
  wled: 'WLED'
}

export const driverTypeLabel = type => (
  Object.prototype.hasOwnProperty.call(typeLabels, type) ? typeLabels[type] : type
)
