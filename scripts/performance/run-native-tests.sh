#!/usr/bin/env bash
set -euo pipefail

target=${1:?Usage: bash scripts/performance/run-native-tests.sh user@pi}
ssh_options=(-o BatchMode=yes)
if [[ -n ${REEF_PI_SSH_SOCKET:-} ]]; then
  ssh_options+=(-S "$REEF_PI_SSH_SOCKET")
fi
remote() { ssh "${ssh_options[@]}" -- "$target" "$@"; }

case "$(remote 'echo "$(uname -m)-$(getconf LONG_BIT)"')" in
  armv7l-32|aarch64-32) export GOARCH=arm GOARM=7 ;;
  aarch64-64) export GOARCH=arm64 ;;
  *) echo "This suite supports ARMv7 and ARM64 Raspberry Pi targets" >&2; exit 1 ;;
esac
export GOOS=linux CGO_ENABLED=0
cd "$(dirname "$0")/../.."
build=$(mktemp -d)
trap 'rm -rf -- "$build"' EXIT
go test -c -o "$build/" ./controller/storage ./controller/utils \
  ./controller/device_manager/drivers/ds18b20 ./controller/pwm_profile ./controller/telemetry

# The target owns and cleans up its scratch directory, even if a test fails.
tar -C "$build" -cf - storage.test utils.test ds18b20.test pwm_profile.test telemetry.test |
  remote 'set -eu
    scratch=$(mktemp -d)
    trap '\''rm -rf -- "$scratch"'\'' EXIT
    cd "$scratch"
    tar -xf -
    for suite in storage utils ds18b20 pwm_profile telemetry; do
      mkdir "$suite"
      if (cd "$suite" && "../$suite.test" -test.v -test.timeout=5m) > "$suite.log" 2>&1; then
        printf "%s passed: " "$suite"
        grep -c "^--- PASS:" "$suite.log"
      else
        cat "$suite.log"
        exit 1
      fi
    done'
