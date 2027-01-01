# Storage schema and migrations

The database stores its schema version in the `schema` bucket, under the key
`version`. `storage.Open` brings every database to `LatestSchema()` before
anything reads it. The daemon, `reset-password` and the writing actions of
`reef-pi db` (`create`, `update`, `delete`) all open the database through it, so
a database without a version stamp is always one written before versioning
existed. The reading actions (`buckets`, `list`, `show`) use `OpenReadOnly`,
which opens a database of any schema without changing it and warns when the
schema differs. (`NewStore` skips the check: it is only for tests that build
such databases.)

| Database | What `Open` does |
|---|---|
| empty (new install) | stamps the latest version |
| buckets but no version (written by 7.0-rc1 or earlier) | treats it as v0 and migrates it |
| older version | runs the pending migrations |
| current version | nothing |
| newer version (after a rollback) | refuses to start |

All pending migrations and the new version stamp are written in one bolt
transaction, so a failure or a power cut leaves the database unchanged. No
copy of the database is kept: to roll back to a release with an older schema,
restore a backup downloaded from that release before upgrading. A
database restore upload (`ValidateDatabaseFile`) is refused if it is newer than
the running code, or if its stored version is not a valid one. For an older
one, the pending migrations are run and rolled back before the upload is
accepted, so one that would fail at the next start is refused instead. It is
migrated for real on the next start.

## Schema by release

The schema version is not the reef-pi version: it only goes up when a
migration is added. Keep this table up to date at every release, so whoever
rolls back knows which releases can read their database.

| Release | Writes schema |
|---|---|
| 6.0 and earlier | v0 (no version stored) |
| 7.0-rc1 | v0 (no version stored) |
| 7.0 | v4 |

## Adding a migration

Most changes need none. A new field whose zero value keeps the old behaviour
is safe without one. Add a migration only when existing data has to change
shape (a rename, a move, a change of unit or type, a bucket split).

1. Append an entry to `migrations` in `schema.go` with the next `Version`.
   Never edit or remove an existing entry: databases in the field have
   already run it.
2. Work on raw JSON (`map[string]any`) of the buckets you change, never on the
   module's current struct. That struct will change again, and the migration
   has to keep doing exactly what it did.
3. Handle missing buckets and fields: not every installation uses every module.
4. Add the new version to the "Schema by release" table, for the release it will ship in.
5. Test it with JSON from before and after the migration (see
   `TestMigrationRenamingAStoredField`). `TestUpgradeFromReleasedDatabases` in
   `controller/daemon` must still pass on every release fixture.
