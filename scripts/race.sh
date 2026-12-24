#!/bin/bash
# Run the Go test suite repeatedly to shake out flaky and racy tests.
# Exits non-zero on the first failing run.
set -euo pipefail

cycles="${1:-1}"
echo "Cycle:${cycles}"
for i in $(seq 1 "${cycles}")
do
  echo "Attempt: $i"
  make test
done
