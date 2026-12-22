export default function controllerName (info) {
  return (typeof info?.name === 'string' && info.name.trim()) || 'reef-pi'
}
