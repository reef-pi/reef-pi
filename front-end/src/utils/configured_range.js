export function configuredRange (minimum, maximum) {
  return minimum != null && maximum != null && Number.isFinite(Number(minimum)) && Number.isFinite(Number(maximum)) && Number(minimum) < Number(maximum)
    ? [Number(minimum), Number(maximum)]
    : null
}
