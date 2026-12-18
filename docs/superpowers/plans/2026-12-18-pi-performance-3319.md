# Raspberry Pi benchmark implementation plan

**Goal** — Compare 6.0 to 0405cb58 on the same Pi without touching the installed controller.

**Architecture** — Use one cross-built daemon, file-backed fixtures, a loopback database and fresh Chromium processes. Distinguish sampling issues from application costs.

**Tech stack** — Node 22, Playwright Chromium, Jest, Go, Linux procfs.

**Spec** — [Pi 3 A+ repeat](../specs/2026-12-18-pi-performance-3319-design.md).

- [x] Verify immutable refs and locked builds, Pi identity, temperature, throttle status and installed service.
- [x] In front-end/scripts/performance/desktop-runner-core.test.js reproduce the preloaded cold page and wrong sampler route. Verify both failures with npm run jest -- --runInBand desktop-runner-core.
- [x] Correct the adapter and round lifecycle. Run the performance suite and target shell tests.
- [x] Deploy to scratch, verify loopback, alternate five pairs with 60 second dwell and stop the disposable process.
- [x] Validate and redact results, run npm run perf:report, review every material row and link evidence from the protocol.
- [x] Reproduce drawer link displacement in dashboard-and-responsive.spec.js on Chromium, Firefox and WebKit.
- [x] Remove horizontal movement from the drawer entrance in _shell.scss. Rebuild and verify the same tests.
- [x] Compare the seeded navigation profile before and after the fix using profile-navigation.mjs.
