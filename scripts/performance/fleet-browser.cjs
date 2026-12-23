/* global requestAnimationFrame */
const { chromium, expect } = require('@playwright/test')
const { LoginPage } = require('../../front-end/e2e/pages/loginPage')
;(async () => {
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ baseURL: 'http://127.0.0.1:19346', viewport: { width: 1440, height: 900 } })
    page.setDefaultTimeout(6000)
    const errors = []
    page.on('pageerror', () => errors.push('pageerror'))
    page.on('response', r => { if (r.status() >= 400 && !r.url().endsWith('/api/me')) errors.push(r.status()) })
    const login = new LoginPage(page); await login.goto(); await login.login()
    const s = await (await page.request.get('/api/settings')).json()
    if (s.name !== 'Fleet 3452' || s.capabilities.dev_mode !== true) throw Error('unsafe')
    if (process.argv.includes('--seed')) {
      const { seedFullSmokeConfiguration } = require('../../front-end/e2e/fixtures/apiSeed')
      // The shared seeder expects a reset after its empty-collection checks.
      // A fresh store needs none. Never forward deletes or reset requests.
      const api = {
        async fetch (path, { method, data }) {
          if (path === '/api/dev/smoke/reset') return { ok: () => true, text: async () => '' }
          if (!path.startsWith('/api/') || method === 'DELETE') throw Error('Expected fresh store')
          if (path === '/api/equipment' && data) data.name += ' (Virtual)'
          if (data?.enable) data.enable = false
          if (data?.control) data.control = false
          if (data?.regiment) data.regiment.enable = false
          if (path === '/api/timers' && data) data.target.duration = 2
          if (path === '/api/macros' && data) {
            for (const step of data.steps) if (step.type === 'wait') step.config.duration = 2
          }
          return page.request.fetch(path, { method, data, maxRedirects: 0 })
        }
      }
      await seedFullSmokeConfiguration(api, { fileDrivers: true })
      await page.reload()
    }
    await page.getByTestId('smoke-tab-dashboard').first().waitFor()
    const samples = {}
    for (let i = 0; i < 6; i++) {
      for (const name of ['equipment', 'timers', 'dashboard']) {
        const tab = page.getByTestId('smoke-tab-' + name).first()
        const start = performance.now()
        await tab.click()
        await expect(tab).toHaveAttribute('aria-current', 'page', { timeout: 2000 })
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(1)))))
        ;(samples[name] ??= []).push(Math.round(performance.now() - start))
      }
    }
    console.log(JSON.stringify({ version: browser.version(), samples, errors }))
  } finally { await browser.close() }
})().catch(e => { console.error(e); process.exitCode = 1 })
