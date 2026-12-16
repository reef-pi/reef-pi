const { defineConfig } = require('@playwright/test')
const config = require('./playwright.config')

const setup = config.projects.find(project => project.name === 'setup')
const smoke = config.projects.find(project => project.name === 'smoke-chromium')
const port = Number(process.env.REEF_PI_UX_PORT || 8080)
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid development server port')

// Only use an explicitly running local development fixture. Never start or
// redirect a controller during these tests, which replace the smoke data.
module.exports = defineConfig({
  ...config,
  webServer: undefined,
  use: { ...config.use, baseURL: 'http://127.0.0.1:' + port },
  projects: [
    setup,
    ...['chromium', 'firefox', 'webkit'].map(browserName => ({
      ...smoke,
      name: 'ux-' + browserName,
      grep: /UX regression:/,
      use: { ...smoke.use, browserName }
    }))
  ]
})
