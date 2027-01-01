# reef-pi · Codex rules

Read these in order before doing anything:
1. front-end/design-system/SKILL.md  — design constraints
2. front-end/design-system/github_issues/CLAUDE.md  — operating manual (shared by Claude Code and Codex)
3. front-end/design-system/github_issues/STRATEGY.md  — sequencing
4. front-end/design-system/github_issues/BACKLOG.md  — what to pick next

Hard rules:
- Tokens live in front-end/assets/sass/_tokens.scss and mirror
  front-end/design-system/colors_and_type.css.
- No raw hex literals in new code. Use var(--reefpi-*).
- One PR per issue. Commit prefix: [Codex design] (Claude Code uses
  [claude design]; where github_issues/CLAUDE.md says [claude design],
  Codex uses [Codex design]).
- Ship behind a flag when the issue says so.
- Before any implementation work: create a feature branch.
  Never commit implementation code directly to main.
  Use: git checkout -b <feature-name> before first commit.

Persisted data (upgrades must keep users' databases working):
- Never rename, remove or change the type of a JSON field that is stored
  in the database (struct tags in controller/ and drivers config).
- A new stored field must work when it is missing from old data: its zero
  value must mean the old behaviour.
- A change of stored shape needs a migration: append it to
  controller/storage/schema.go (see controller/storage/README.md) and test
  it with the old shape.
- TestUpgradeFromReleasedDatabases (controller/daemon) loads databases
  written by released versions; it runs in CI. If it fails, fix the code,
  never the fixtures in controller/daemon/testdata/upgrade/.
- When a version is released, record its fixture there (see its README.md).
