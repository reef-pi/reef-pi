#!/usr/bin/env bash
# Fills a fresh reef-pi database with one entity of every kind, through the
# API of the release that is running. See README.md for the whole procedure.
#
#   record-fixture.sh connectors   # first run: settings, drivers, connectors
#   record-fixture.sh modules      # after a restart: module entities
#
# BASE defaults to http://localhost:18080.
set -euo pipefail
BASE=${BASE:-http://localhost:18080}
JAR=$(mktemp)
trap 'rm -f "$JAR"' EXIT

curl -sf -c "$JAR" -X POST -d '{"user":"reef-pi","password":"reef-pi"}' "$BASE/auth/signin" >/dev/null

call() {
  local code
  code=$(curl -s -b "$JAR" -o /dev/stderr -w '%{http_code}' -X "$1" "$BASE$2" -d "$3")
  echo " <- $1 $2 [$code]" >&2
  [ "$code" = 200 ] || { echo "failed: $1 $2" >&2; exit 1; }
}

case "${1:-}" in
connectors)
  settings=$(curl -sf -b "$JAR" "$BASE/api/settings" |
    python3 -c 'import sys,json;d=json.load(sys.stdin);d["capabilities"]["journal"]=True;print(json.dumps(d))')
  call POST /api/settings "$settings"
  call PUT /api/drivers '{"name":"ADC","type":"ads1115","config":{"Address":72,"Gain 1":"2/3","Gain 2":"2/3","Gain 3":"2/3","Gain 4":"2/3"}}'
  call PUT /api/outlets '{"name":"Heater outlet","pin":16,"driver":"rpi","reverse":false}'
  call PUT /api/outlets '{"name":"ATO pump outlet","pin":22,"driver":"rpi","reverse":true}'
  call PUT /api/jacks '{"name":"Light jack","pins":[0,1],"driver":"rpi","reverse":false}'
  call PUT /api/jacks '{"name":"Doser jack","pins":[0],"driver":"rpi","reverse":false}'
  call PUT /api/inlets '{"name":"Float switch","pin":17,"driver":"rpi","reverse":false}'
  call PUT /api/analog_inputs '{"name":"pH ADC","pin":0,"driver":"1"}'
  echo "Restart the daemon so the journal module loads, then run: $0 modules"
  ;;
modules)
  call PUT /api/equipment '{"name":"Heater","outlet":"1","on":false,"stay_off_on_boot":false}'
  call PUT /api/equipment '{"name":"ATO pump","outlet":"2","on":false,"stay_off_on_boot":true}'
  call PUT /api/lights '{"name":"Main light","jack":"1","enable":true,"channels":{"0":{"name":"White","min":0,"max":100,"pin":0,"color":"","profile":{"type":"fixed","config":{"start":"09:00:00","end":"19:00:00","value":40},"min":0,"max":100}},"1":{"name":"Blue","min":0,"max":100,"pin":1,"color":"","profile":{"type":"diurnal","config":{"start":"09:00:00","end":"19:00:00"},"min":0,"max":80}}}}'
  call PUT /api/tcs '{"name":"Tank temp","sensor":"28-devmodeenable","enable":true,"control":true,"heater":"1","cooler":"","min":24,"max":26,"hysteresis":0.5,"period":60,"fahrenheit":false,"one_shot":false,"is_macro":false,"notify":{"enable":true,"min":22,"max":28},"chart":{"ymin":20,"ymax":30,"color":"#000"}}'
  call PUT /api/atos '{"name":"Top off","inlet":"1","pump":"2","enable":true,"control":true,"period":120,"disable_on_alert":true,"one_shot":false,"is_macro":false,"notify":{"enable":true,"max":30}}'
  call PUT /api/phprobes '{"name":"pH probe","analog_input":"1","enable":true,"control":false,"period":60,"min":7.8,"max":8.3,"hysteresis":0.1,"upper_eq":"","downer_eq":"","one_shot":false,"is_macro":false,"notify":{"enable":true,"min":7.6,"max":8.5},"chart":{"ymin":7,"ymax":9,"color":"#000","unit":"pH"}}'
  call PUT /api/doser/pumps '{"name":"Alk doser","jack":"2","pin":0,"type":"","regiment":{"enable":true,"duration":10,"speed":50,"volume":5,"schedule":{"day":"*","hour":"8","minute":"0","second":"0","week":"*","month":"*"}}}'
  call PUT /api/macros '{"name":"Feed mode","reversible":true,"steps":[{"type":"equipment","config":{"id":"2","on":false}},{"type":"wait","config":{"duration":600}},{"type":"alert","config":{"title":"Feed","message":"Feeding done"}}]}'
  call PUT /api/timers '{"name":"Heater check","enable":true,"type":"equipment","month":"*","week":"*","day":"*","hour":"6","minute":"0","second":"0","target":{"id":"1","on":true,"revert":true,"duration":300}}'
  call PUT /api/timers '{"name":"Water change","enable":true,"type":"reminder","month":"*","week":"0","day":"*","hour":"10","minute":"0","second":"0","target":{"title":"Water change","message":"Change 10%"}}'
  call PUT /api/journal '{"name":"Alkalinity","unit":"dKH","description":"Weekly test"}'
  call POST /api/journal/1/record '{"value":8.2,"timestamp":"Dec-01-07:00, 2022","comment":"ok"}'
  ;;
*)
  echo "usage: $0 connectors|modules" >&2
  exit 2
  ;;
esac
