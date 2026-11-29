#!/bin/sh
set -eu

script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd -P)
target="$script_dir/target-control.sh"
sampler="$script_dir/sample-process.sh"
fixture_proc="$script_dir/fixtures/proc"
test_root=$(mktemp -d "${TMPDIR:-/tmp}/reef-pi-performance-target.XXXXXX")
workspace="$test_root/workspace"
outside_database="$test_root/outside.db"
database="$workspace/data/benchmark.db"
binary=$(realpath /bin/true)

cleanup () {
  if [ -n "${live_pid:-}" ]; then
    kill "$live_pid" 2>/dev/null || true
    wait "$live_pid" 2>/dev/null || true
  fi
  rm -rf "$test_root"
}
trap cleanup EXIT INT TERM

fail () {
  echo "FAIL: $1" >&2
  exit 1
}

expect_failure () {
  label=$1
  shift
  if "$@" >/dev/null 2>&1; then
    fail "$label unexpectedly succeeded"
  fi
}

mkdir -p "$workspace/artifacts/baseline/ui/assets" "$workspace/artifacts/candidate/ui/assets" "$workspace/data"
printf '%s\n' '{"variant":"baseline","sha":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}' > "$workspace/artifacts/baseline/manifest.json"
printf '%s\n' '{"variant":"candidate","sha":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"}' > "$workspace/artifacts/candidate/manifest.json"

expect_failure "production database" \
  sh "$target" validate --workspace "$workspace" --variant baseline --binary "$binary" --database /var/lib/reef-pi/reef-pi.db
expect_failure "database outside workspace" \
  sh "$target" validate --workspace "$workspace" --variant baseline --binary "$binary" --database "$outside_database"

mv "$workspace/artifacts/baseline/manifest.json" "$workspace/artifacts/baseline/manifest.saved"
expect_failure "missing variant manifest" \
  sh "$target" validate --workspace "$workspace" --variant baseline --binary "$binary" --database "$database"
mv "$workspace/artifacts/baseline/manifest.saved" "$workspace/artifacts/baseline/manifest.json"

sh "$target" validate --workspace "$workspace" --variant baseline --binary "$binary" --database "$database"

sleep_binary=$(realpath /bin/sleep)
"$sleep_binary" 30 &
live_pid=$!
mkdir -p "$workspace/run"
printf '%s\n' "$live_pid" > "$workspace/run/reef-pi.pid"
printf '%s\n' "$binary" > "$workspace/run/reef-pi.binary"
expect_failure "stop with mismatched executable" \
  sh "$target" stop --workspace "$workspace" --variant baseline --binary "$binary" --database "$database"
kill -0 "$live_pid" 2>/dev/null || fail "mismatched stop killed the process"
printf '%s\n' "$sleep_binary" > "$workspace/run/reef-pi.binary"
sh "$target" stop --workspace "$workspace" --variant baseline --binary "$sleep_binary" --database "$database"
if kill -0 "$live_pid" 2>/dev/null; then
  fail "matching stop left the process running"
fi
wait "$live_pid" 2>/dev/null || true
live_pid=

proc_copy="$test_root/proc"
cp -R "$fixture_proc" "$proc_copy"
rm "$proc_copy/4242/status"
expect_failure "missing process status" \
  sh "$sampler" --pid 4242 --duration 0 --interval 1 --output "$test_root/missing-status.csv" --proc-root "$proc_copy"
cp "$fixture_proc/4242/status" "$proc_copy/4242/status"
rm "$proc_copy/4242/stat"
expect_failure "missing process stat" \
  sh "$sampler" --pid 4242 --duration 0 --interval 1 --output "$test_root/missing-stat.csv" --proc-root "$proc_copy"

cp "$fixture_proc/4242/stat" "$proc_copy/4242/stat"
sample_output="$test_root/sample.csv"
sh "$sampler" --pid 4242 --duration 0 --interval 1 --output "$sample_output" --proc-root "$proc_copy"
[ "$(sed -n '1p' "$sample_output")" = 'timestamp_ms,pid,start_ticks,rss_kb,process_ticks,uptime_ticks,cpu_count' ] || fail "unexpected sampler header"
sample_row=$(sed -n '2p' "$sample_output")
[ "$(printf '%s\n' "$sample_row" | cut -d, -f2-7)" = '4242,98765,12345,150,123456,2' ] || fail "unexpected sampler values: $sample_row"

identity_output="$test_root/identity-change.csv"
sh "$sampler" --pid 4242 --duration 2 --interval 1 --output "$identity_output" --proc-root "$proc_copy" >/dev/null 2>&1 &
sampler_pid=$!
sleep 0.2
sed 's/98765/98766/' "$proc_copy/4242/stat" > "$proc_copy/4242/stat.next"
mv "$proc_copy/4242/stat.next" "$proc_copy/4242/stat"
if wait "$sampler_pid"; then
  fail "PID identity change unexpectedly succeeded"
fi
[ ! -e "$identity_output" ] || fail "failed sampler published partial output"

echo "target-control tests passed"
