#!/usr/bin/env bash
set -euo pipefail
IFS= read -r -s -p 'Shelly admin password (hidden): ' shelly_password </dev/tty
printf '\n' >&2
printf '%s' "$shelly_password" | ./node_modules/.bin/tsx scripts/connect-shelly.ts "$@"
unset shelly_password
