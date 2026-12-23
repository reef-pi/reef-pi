# Dashboard grid implementation plan

**Goal** — Display only saved cells on desktop and mobile.

**Architecture** — Render SavedCharts directly, reuse Config for edits and keep the action in PageHeader. Use the existing blank panel type for new dashboard records.

**Tech stack** — Go, React, Jest and Playwright.

- [x] Reproduce automatic rows with empty and populated API fixtures and check the initial dashboard repository record.
- [x] Remove the overview from dashboard/main.jsx, keep the shell controls accessible and change the initial grid in controller/daemon/dashboard.go.
- [x] Verify grid order, settings, save and reload, update affected browser expectations, build and inspect both viewport sizes.
