const { defineConfig } = require('@playwright/test')

module.exports = defineConfig({
  testDir: './front-end/e2e',
  fullyParallel: false,
  workers: 1,
  timeout: 60000,
  expect: {
    timeout: 10000
  },
  reporter: process.env.CI
    ? [['list'], ['html', { open: 'never' }]]
    : [['list']],
  outputDir: 'test-results/playwright',
  use: {
    baseURL: 'http://127.0.0.1:8080',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure'
  },
  webServer: {
    command: 'make start-dev',
    url: 'http://127.0.0.1:8080/',
    reuseExistingServer: !process.env.CI,
    timeout: 120000
  },
  projects: [
    {
      name: 'setup',
      testMatch: /.*\.setup\.js/
    },
    {
      name: 'smoke-chromium',
      dependencies: ['setup'],
      testMatch: /specs\/(auth-and-shell|dashboard-and-responsive|seeded-configuration|p1-core-responsive|temperature-ato-responsive|ph-doser-responsive|timers-macros-responsive|lighting-responsive|camera-journal-responsive|integrations-responsive|localization-responsive|full-smoke-coverage|connectors-crud|form-validation|configuration-tabs|configuration-subpages-responsive|crud-equipment-timers-lighting|panel-expand|error-surfaces|crud-temperature-ph-ato|crud-doser-macros|auth-flows|api-tokens|deep-links|modules-misc|alerts-stream|dashboard-requests|dashboard-series|detail-chart-axes|dashboard-stat)\.spec\.js/,
      use: {
        browserName: 'chromium',
        storageState: 'front-end/e2e/.auth/user.json'
      }
    },
    {
      name: 'ui-audit-chromium',
      dependencies: ['setup'],
      testMatch: /specs\/ui-audit\/.*\.spec\.js/,
      outputDir: 'test-results/ui-audit/playwright',
      use: {
        browserName: 'chromium',
        storageState: 'front-end/e2e/.auth/user.json',
        viewport: { width: 1440, height: 1000 }
      }
    },
    {
      name: 'a11y-chromium',
      dependencies: ['setup'],
      testMatch: /specs\/accessibility\/.*\.spec\.js/,
      timeout: 300000,
      outputDir: 'test-results/accessibility/playwright',
      use: {
        browserName: 'chromium',
        storageState: 'front-end/e2e/.auth/user.json',
        viewport: { width: 1440, height: 1000 }
      }
    },
    {
      name: 'guide-screenshots-desktop',
      dependencies: ['setup'],
      testMatch: /guides\/guide-\d+\.spec\.js/,
      timeout: 180000,
      use: {
        browserName: 'chromium',
        storageState: 'front-end/e2e/.auth/user.json',
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: 2
      }
    },
    {
      name: 'guide-screenshots-mobile',
      dependencies: ['setup'],
      testMatch: /guides\/guide-\d+\.spec\.js/,
      timeout: 180000,
      use: {
        browserName: 'chromium',
        storageState: 'front-end/e2e/.auth/user.json',
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true
      }
    },
    {
      name: 'integration-chromium',
      dependencies: ['setup'],
      testMatch: /specs\/integration\/.*\.spec\.js/,
      timeout: 180000,
      use: {
        // Fail a missing control in seconds with a clear message instead of hanging until the test timeout.
        actionTimeout: 15000,
        browserName: 'chromium',
        storageState: 'front-end/e2e/.auth/user.json'
      }
    }
  ]
})
