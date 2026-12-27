#!/bin/bash
# Run the mDNS tests against a real avahi-daemon: publishing, renames on
# collisions, avahi restarts and host name changes. The tests restart
# avahi-daemon and change its host name, so run this as root in a throwaway
# Linux container, never on a host whose avahi you care about. CI runs it in
# the golang image; locally:
#
#	docker run --rm -v "$PWD":/src -w /src golang:1.26 scripts/avahi-integration.sh
set -euo pipefail

if [ "$(id -u)" != 0 ]; then
  echo "run this as root in a throwaway container" >&2
  exit 1
fi

if ! command -v avahi-daemon >/dev/null || ! command -v avahi-browse >/dev/null; then
  apt-get update -qq
  DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends dbus avahi-daemon avahi-utils
fi

mkdir -p /run/dbus
if [ ! -S /run/dbus/system_bus_socket ]; then
  dbus-daemon --system --fork
fi
sed -i 's/^#\?enable-dbus=.*/enable-dbus=yes/' /etc/avahi/avahi-daemon.conf
avahi-daemon --kill 2>/dev/null || true
avahi-daemon --no-drop-root --no-rlimits -D
# Wait for avahi to register its host name before publishing.
for _ in $(seq 1 50); do
  avahi-resolve --name "$(hostname).local" >/dev/null 2>&1 && break
  sleep 0.2
done

REEF_PI_AVAHI_RESTART=1 go test -race -count=1 -tags avahi_integration -run Avahi -v ./controller/daemon/
