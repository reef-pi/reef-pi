#!/bin/sh
set -eu

deb=${1:?Usage: check-deb-arch.sh package.deb}
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
dpkg-deb -x "$deb" "$tmp"
arch=$(dpkg-deb -f "$deb" Architecture)
machine=$(LC_ALL=C readelf -h "$tmp/usr/bin/reef-pi" | awk -F ': *' '/Machine:/ {print $2}')
case "$machine" in
    "Advanced Micro Devices X86-64") expected=amd64 ;;
    AArch64) expected=arm64 ;;
    ARM) expected=armhf ;;
    *) echo "Unsupported ELF machine: $machine" >&2; exit 1 ;;
esac
if [ "$arch" != "$expected" ]; then
    echo "$deb declares $arch but $machine requires $expected" >&2
    exit 1
fi
