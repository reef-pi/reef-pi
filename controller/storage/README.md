# Storage schema and migrations

The database stores its schema version in the `schema` bucket, under the key
`version`. `storage.Open`, which the daemon uses, brings every database to
`LatestSchema()` before anything reads it:

| Database | What `Open` does |
|---|---|
| empty (new install) | stamps the latest version |
| buckets but no version (written by 7.0 or earlier) | treats it as v0 and migrates it |
| older version | copies it to `<db>.pre-v<latest>`, then runs the pending migrations |
| current version | nothing |
| newer version (after a rollback) | refuses to start and names the backups to restore |

All pending migrations and the new version stamp are written in one bolt
transaction, so a failure or a power cut leaves the database unchanged. A
database restore upload (`ValidateDatabaseFile`) is refused if it is newer than
the running code. An older one is migrated on the next start.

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
4. Test it with JSON from before and after the migration (see
   `TestMigrationRenamingAStoredField`). `TestUpgradeFromReleasedDatabases` in
   `controller/daemon` must still pass on every release fixture.
