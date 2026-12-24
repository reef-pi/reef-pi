# Read-only fleet power telemetry · #3452

Offline starter for one HS300 on a trusted private network. No deployment
is implied. Use only after the owner supplies a verified strip address and
outlet map. Never identify outlets by toggling loads or scanning the network.

## Workstation

Keep a mode 0600 JSON file outside the repository. Replace placeholders
with a private IP and port 9999, the exact child ID from the strip and its
case-sensitive alias. Use one entry per monitored outlet (1–6). Board labels
must be unique lowercase slugs, at most 32 characters.

```json
{"address":"<private-IP>:9999","outlets":[
  {"board":"pi4","id":"<stable-child-id>","alias":"<confirmed-alias>"}
]}
```

Build from the root with `go build -o /tmp/hs300 ./scripts/performance/hs300`
and run one unprivileged instance with `/tmp/hs300 /path/to/private.json`.
It immediately polls the mapped device. Only GET /metrics on loopback
port 9817 is served. The serial reader reuses tplink transport, Plug and
HS300EmeterCmd with strict response decoding. No relay methods are exposed.
Polls start about 15 s apart with a minimum 1 s pause, with existing 2 s
dial and 2 s I/O timeouts per request. HTTP scrapes only read the cache.

A failed read, ID/alias mismatch, missing register or nonzero device error
suppresses the entire strip sample. Success also drops to zero at 30 s age.
Age starts at the beginning of the last complete poll and cannot detect
a frozen device-side register. Treat missing values as unknown. Recheck
firmware field availability on real hardware before using these series.
The AC readings include PSU losses. Sampling cannot measure transient
peaks or GPIO current. Energy is a resettable register converted from Wh.

## Offline validation

```sh
go test -count=1 -race ./drivers/tplink ./scripts/performance/hs300
promtool check config scripts/performance/hs300/prometheus.example.yml
```

With promtool on PATH the loopback test also runs `promtool check metrics`.
The standalone example deliberately uses an invalid node hostname. Keep a
backup of the central config. Verify existing service health, storage,
listen address and recovery procedure before merging the two jobs into a
private copy. Repeat the node target per board. Check the full candidate with
promtool and review before any reload. Confirm up and label joins afterwards.
Keep run labels bounded (qualification, soak, recovery), with unique trial
IDs and timestamps in the external run log.

## Node Exporter and Grafana starter

Plan one unprivileged node_exporter per Pi on its private interface,
accessible only to the central scraper. Verify thermal_zone collector
availability and identify the CPU zone against sysfs per model. Use the
textfile collector for an atomically replaced .prom file with separate
current and historical throttling flags and a last-success timestamp.
Missing access must stay unknown. Monitor textfile age. Compare identical
Zero W idle and load intervals with and without a 15 s scrape to measure
exporter CPU, RSS and latency overhead before enabling fleet-wide.

Use board and run as the panel legend. Keep gaps visible. Example queries:

| Panel | PromQL |
|---|---|
| AC watts | `reef_hs300_power_watts` |
| AC amperes | `reef_hs300_current_amperes` |
| AC volts | `reef_hs300_voltage_volts` |
| Energy register (J) | `reef_hs300_energy_joules` |
| Freshness | `reef_hs300_age_seconds` and `reef_hs300_success` |
| CPU °C (select verified zone) | `node_thermal_zone_temp{job="reef_nodes"}` |
| CPU busy % | `100 * (1 - avg by (board,run) (rate(node_cpu_seconds_total{job="reef_nodes",mode="idle"}[2m])))` |
| Available bytes | `node_memory_MemAvailable_bytes{job="reef_nodes"}` |
| Storage writes B/s | `rate(node_disk_written_bytes_total{job="reef_nodes"}[2m])` |
| Network receive B/s | `rate(node_network_receive_bytes_total{job="reef_nodes"}[2m])` |
| Scrape health | `up{job=~"reef_nodes|reef_power"}` |

Align clocks before comparing with reef-pi process metrics and load logs.
No node exporter, flag writer or dashboard is installed by this command.
