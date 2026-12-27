# Dashboard Stat implementation plan

1. Write runtime tests for running, reverse step, failure, idle, restart and serialized GET. Run them red. Track runtime in the existing macro lifecycle and regenerate the OpenAPI Go code. Run backend tests with the race detector.
2. Write dashboard tests for saved source IDs, present-state interpretation, genuine zero, failure and source sharing. Run them red. Add the Stat option, read adapters and polling, and the compact card in the existing grid.
3. Exercise the authenticated dashboard editor and saved grid in Chromium with synthetic sources. Verify all source types, save and reload, legacy charts, narrow widths, contrast, and four themes. Capture the rendered dashboard and run Impeccable.
4. Verify build, lint, Jest and relevant Go and browser suites. Push one issue branch and check hosted tests for the exact PR head.
