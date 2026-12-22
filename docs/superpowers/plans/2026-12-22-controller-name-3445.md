# Controller name implementation plan

**Goal** — Show the saved name consistently across signed-in views.

**Architecture** — Keep the existing info endpoint and Redux state. Feed the same name to the dashboard and shell and update it on settings success.

**Tech stack** — Go httptest, React, Redux, Jest and Playwright.

- [ ] In controller/daemon/api_test.go POST a rename and GET info without restarting. Verify the stale startup value, then wire the settings repository into the system summary and rerun go test ./controller/daemon ./controller/modules/system ./controller/settings.
- [ ] In front-end/src/dashboard/main.test.js and redux action tests cover loading, blank names, custom text and successful saves. Pass the normalized name through DashboardV2 to SystemStrip and through MainPanel to both navigation layouts. Align the tab title and preview defaults.
- [ ] Exercise Settings save, reload and mobile drawer in dashboard-and-responsive.spec.js. Run Jest, npm run build and local Chromium with synthetic responses. Review the diff and open a PR for #3445.
