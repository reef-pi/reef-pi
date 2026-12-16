#!/bin/sh
set -eu

pid=
duration=
interval=
output=
proc_root=/proc

usage () {
  echo "Usage: sample-process.sh --pid <pid> --duration <seconds> --interval <seconds> --output <csv> [--proc-root /proc]" >&2
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --pid) pid=${2:-}; shift 2 ;;
    --duration) duration=${2:-}; shift 2 ;;
    --interval) interval=${2:-}; shift 2 ;;
    --output) output=${2:-}; shift 2 ;;
    --proc-root) proc_root=${2:-}; shift 2 ;;
    *) usage; exit 2 ;;
  esac
done

case "$pid" in ''|*[!0-9]*) usage; exit 2 ;; esac
case "$duration" in ''|*[!0-9]*) usage; exit 2 ;; esac
case "$interval" in ''|*[!0-9]*|0) usage; exit 2 ;; esac
[ -n "$output" ] || { usage; exit 2; }

status_file="$proc_root/$pid/status"
stat_file="$proc_root/$pid/stat"
uptime_file="$proc_root/uptime"
cpuinfo_file="$proc_root/cpuinfo"
for required_file in "$status_file" "$stat_file" "$uptime_file" "$cpuinfo_file"; do
  [ -r "$required_file" ] || { echo "Required proc file is unavailable: $required_file" >&2; exit 1; }
done

clock_ticks=$(getconf CLK_TCK)
case "$clock_ticks" in ''|*[!0-9]*) echo "Unable to determine CLK_TCK" >&2; exit 1 ;; esac
cpu_count=$(grep -c '^processor[[:space:]]*:' "$cpuinfo_file")
[ "$cpu_count" -gt 0 ] || { echo "Unable to determine CPU count" >&2; exit 1; }

read_stat_fields () {
  stat_line=$(sed -n '1p' "$stat_file")
  [ -n "$stat_line" ] || return 1
  stat_tail=${stat_line##*) }
  set -- $stat_tail
  [ "$#" -ge 20 ] || return 1
  process_ticks=$((${12} + ${13}))
  start_ticks=${20}
}

read_rss () {
  rss_kb=$(awk '/^VmRSS:/ { print $2; found=1; exit } END { if (!found) exit 1 }' "$status_file")
}

read_uptime_ticks () {
  uptime_ticks=$(awk -v ticks="$clock_ticks" '{ printf "%.0f", $1 * ticks; found=1; exit } END { if (!found) exit 1 }' "$uptime_file")
}

read_stat_fields || { echo "Unable to parse process stat for PID $pid" >&2; exit 1; }
initial_start_ticks=$start_ticks
output_directory=$(dirname -- "$output")
mkdir -p "$output_directory"
temporary_output="$output.tmp.$$"
trap 'rm -f "$temporary_output"' EXIT INT TERM
printf '%s\n' 'timestamp_ms,pid,start_ticks,rss_kb,process_ticks,uptime_ticks,cpu_count' > "$temporary_output"

started_at=$(date +%s)
while :; do
  [ -r "$status_file" ] && [ -r "$stat_file" ] || { echo "Process $pid disappeared during sampling" >&2; exit 1; }
  read_stat_fields || { echo "Unable to parse process stat for PID $pid" >&2; exit 1; }
  [ "$start_ticks" = "$initial_start_ticks" ] || { echo "PID $pid identity changed during sampling" >&2; exit 1; }
  read_rss || { echo "Unable to read RSS for PID $pid" >&2; exit 1; }
  read_uptime_ticks || { echo "Unable to read uptime" >&2; exit 1; }
  timestamp_ms=$(date +%s%3N 2>/dev/null || printf '%s000' "$(date +%s)")
  printf '%s,%s,%s,%s,%s,%s,%s\n' \
    "$timestamp_ms" "$pid" "$start_ticks" "$rss_kb" "$process_ticks" "$uptime_ticks" "$cpu_count" >> "$temporary_output"

  elapsed=$(($(date +%s) - started_at))
  [ "$elapsed" -ge "$duration" ] && break
  sleep "$interval"
done

mv "$temporary_output" "$output"
trap - EXIT INT TERM
