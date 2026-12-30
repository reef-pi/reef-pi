# Databases from released versions

`TestUpgradeFromReleasedDatabases` (`controller/daemon/upgrade_compat_test.go`)
starts the current code on a copy of each database here, then reads every
stored entity back through the API. If it fails, an upgrade from that release
would lose or break user data.

| File | Written by | Contents |
|---|---|---|
| `reef-pi-6.0.db` | tag `6.0` | drivers, outlets, jacks, inlets, analog inputs, equipment, light, temperature, ATO, pH, doser, macro, timers, journal |

These files are test data from real releases: **never regenerate or edit one
with newer code.** If the test fails, fix the code (keep the old field, read
both shapes, or add a migration) rather than the fixture.

## Recording a fixture for a new release

1. Build the release in a separate worktree:
   `git worktree add /tmp/reef-pi-X.Y X.Y && cd /tmp/reef-pi-X.Y && go build -o bin/reef-pi ./commands`
2. Dev mode listens on `:8080`. If that port is taken, change the address in
   that worktree's `controller/daemon/settings.go` (the 6.0 fixture used
   `127.0.0.1:18080`). The address is only stored in settings and does not
   change how the other data is stored.
3. Start it on an empty database:
   `printf -- '---\ndatabase: %s/fixture.db\n' "$PWD" > cfg.yaml && DEV_MODE=1 ./bin/reef-pi daemon -config cfg.yaml`
4. `record-fixture.sh connectors`, restart the daemon, then `record-fixture.sh modules`.
   If the release's API has changed, adjust the payloads in the script, but keep the entity names.
5. Stop the daemon. Copy `fixture.db` here as `reef-pi-X.Y.db` and add it to
   `upgradeFixtures`. If it stores new kinds of entity, add them to `upgradeEntities`.
