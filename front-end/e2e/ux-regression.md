# Cross-browser UX regression tests

Use a disposable reef-pi development daemon on a Linux or macOS workstation. The tests reset its data and seed simulated devices. Never forward a live controller to the test port.

1. From a clean test checkout, run `npm ci`, `make go ui` and `npx playwright install chromium firefox webkit`. On Linux, use the Playwright system dependencies for each browser.
2. Start `make start-dev` in the disposable checkout on a trusted development machine. The standard dev daemon listens on all interfaces. Keep the test environment isolated.
3. In a second terminal run `npm run ux:regression`. For an existing local test fixture on a different port, set `REEF_PI_UX_PORT` to its port number. The browser target is restricted to loopback.
4. For one engine, use `npm run ux:regression -- --project=ux-webkit`. Stop the test daemon after the run.

The runner shares the smoke setup and runs serially. It selects smoke cases whose titles begin with `UX regression:`. Add tests to files included by the smoke project. Use simulated responses for failure and retry cases. Treat traces as private. Compact viewports exercise browser layout and keyboard behavior. They cannot measure phone performance or physical touch accuracy.
