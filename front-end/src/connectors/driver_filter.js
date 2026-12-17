// Capability names are defined in hal/driver.go.
export const byCapability = (cap) => {
  return (driver) => {
    for (const pcap in driver.pinmap) {
      if (cap === pcap) {
        return true
      }
    }
    return false
  }
}
