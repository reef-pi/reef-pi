#!/bin/sh
set -eu

action=${1:-}
[ -n "$action" ] || { echo "Action must be validate, activate, or stop" >&2; exit 2; }
shift

workspace=
variant=
binary=
database=

usage () {
  echo "Usage: target-control.sh validate|activate|stop --workspace <path> --variant baseline|candidate --binary <path> --database <path>" >&2
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --workspace) workspace=${2:-}; shift 2 ;;
    --variant) variant=${2:-}; shift 2 ;;
    --binary) binary=${2:-}; shift 2 ;;
    --database) database=${2:-}; shift 2 ;;
    *) usage; exit 2 ;;
  esac
done

case "$action" in validate|activate|stop) ;; *) usage; exit 2 ;; esac
case "$variant" in baseline|candidate) ;; *) echo "Variant must be baseline or candidate" >&2; exit 2 ;; esac
for value in "$workspace" "$binary" "$database"; do
  case "$value" in /*) ;; *) echo "Workspace, binary, and database paths must be absolute" >&2; exit 2 ;; esac
done

workspace=$(realpath -m "$workspace")
binary=$(realpath -m "$binary")
database=$(realpath -m "$database")
[ "$workspace" != / ] || { echo "Workspace must not be the filesystem root" >&2; exit 1; }
[ -x "$binary" ] || { echo "Binary is not executable: $binary" >&2; exit 1; }
case "$database" in
  /var/lib/reef-pi|/var/lib/reef-pi/*) echo "Production reef-pi database paths are prohibited" >&2; exit 1 ;;
esac
case "$database" in
  "$workspace"/*) ;;
  *) echo "Database must be inside the benchmark workspace" >&2; exit 1 ;;
esac

artifact="$workspace/artifacts/$variant"
manifest="$artifact/manifest.json"
[ -d "$artifact/ui" ] || { echo "Artifact UI is missing: $artifact/ui" >&2; exit 1; }
[ -f "$manifest" ] || { echo "Artifact manifest is missing: $manifest" >&2; exit 1; }
manifest_variant=$(sed -n 's/.*"variant"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$manifest" | head -n 1)
manifest_sha=$(sed -n 's/.*"sha"[[:space:]]*:[[:space:]]*"\([0-9a-fA-F]*\)".*/\1/p' "$manifest" | head -n 1)
[ "$manifest_variant" = "$variant" ] || { echo "Artifact manifest variant mismatch" >&2; exit 1; }
printf '%s\n' "$manifest_sha" | grep -Eq '^[0-9a-fA-F]{40}$' || { echo "Artifact manifest SHA is invalid" >&2; exit 1; }

run_directory="$workspace/run"
pid_file="$run_directory/reef-pi.pid"
binary_file="$run_directory/reef-pi.binary"

process_state () {
  process_stat=$(sed -n '1p' "/proc/$1/stat" 2>/dev/null || true)
  [ -n "$process_stat" ] || return 1
  process_tail=${process_stat##*) }
  set -- $process_tail
  printf '%s\n' "$1"
}

process_matches_binary () {
  process_pid=$1
  [ -e "/proc/$process_pid/exe" ] || return 1
  [ "$(readlink -f "/proc/$process_pid/exe")" = "$binary" ] || return 1
  [ "$(process_state "$process_pid")" != Z ]
}

stop_daemon () {
  [ -f "$pid_file" ] || return 0
  recorded_pid=$(sed -n '1p' "$pid_file")
  recorded_binary=$(sed -n '1p' "$binary_file" 2>/dev/null || true)
  [ "$recorded_binary" = "$binary" ] || { echo "Recorded binary does not match requested binary" >&2; return 1; }
  case "$recorded_pid" in ''|*[!0-9]*) echo "Recorded PID is invalid" >&2; return 1 ;; esac
  process_matches_binary "$recorded_pid" || { echo "PID $recorded_pid does not match the recorded binary" >&2; return 1; }
  kill "$recorded_pid"
  attempts=0
  while process_matches_binary "$recorded_pid"; do
    attempts=$((attempts + 1))
    [ "$attempts" -lt 50 ] || { echo "Timed out stopping PID $recorded_pid" >&2; return 1; }
    sleep 0.1
  done
  rm -f "$pid_file" "$binary_file" "$run_directory/reef-pi.variant" "$run_directory/reef-pi.sha"
}

case "$action" in
  validate)
    printf 'Validated %s artifact %s\n' "$variant" "$manifest_sha"
    ;;
  stop)
    stop_daemon
    ;;
  activate)
    mkdir -p "$run_directory" "$(dirname -- "$database")"
    stop_daemon
    temporary_link="$workspace/.active-ui.$$"
    rm -f "$temporary_link"
    ln -s "$artifact/ui" "$temporary_link"
    mv -Tf "$temporary_link" "$workspace/active-ui"
    rm -f "$run_directory/ui"
    ln -s ../active-ui "$run_directory/ui"
    config_file="$run_directory/config.yaml"
    printf 'database: %s\n' "$database" > "$config_file"
    (
      cd "$run_directory"
      DEV_MODE=1 "$binary" daemon -config "$config_file" >> reef-pi.log 2>&1 &
      started_pid=$!
      printf '%s\n' "$started_pid" > "$pid_file"
    )
    printf '%s\n' "$binary" > "$binary_file"
    printf '%s\n' "$variant" > "$run_directory/reef-pi.variant"
    printf '%s\n' "$manifest_sha" > "$run_directory/reef-pi.sha"
    sleep 0.2
    started_pid=$(sed -n '1p' "$pid_file")
    process_matches_binary "$started_pid" || { echo "reef-pi daemon failed to start" >&2; exit 1; }
    printf 'Activated %s artifact %s as PID %s\n' "$variant" "$manifest_sha" "$started_pid"
    ;;
esac
