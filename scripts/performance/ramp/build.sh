#!/bin/sh
set -eu
dest=${1:?specify output directory}
mkdir -p "$dest"
export GOOS=linux CGO_ENABLED=0
for target in arm64 armv7 armv6 amd64; do
  case $target in
    armv*) export GOARCH=arm GOARM=${target#armv} ;;
    *) export GOARCH=$target; unset GOARM ;;
  esac
  go build -trimpath -ldflags='-s -w' -o "$dest/ramp-$target" .
done
