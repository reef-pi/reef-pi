/* global requestAnimationFrame */
const { chromium, expect } = require('@playwright/test')
const { LoginPage } = require('../../front-end/e2e/pages/loginPage')
async function checkGrid (page, populated) {
  const grid = page.getByTestId('smoke-dashboard-v2')
  await expect(grid).toBeAttached()
  if (populated) {
    await expect(grid.locator(':scope > div')).toHaveCount(3)
    await expect(grid.locator(':scope > div > div')).toHaveCount(6)
    await expect(grid.getByRole('switch')).toHaveCount(6)
  } else await expect(grid).toHaveText('')
  await expect(page.locator('.page-description, .reefpi-system-strip, [data-testid^="dashboard-tile-"], [data-testid="dashboard-setup"]')).toHaveCount(0)
  await page.getByTestId('smoke-dashboard-configure').click()
  await expect(page.getByTestId('smoke-dashboard-save')).toBeEnabled()
  await page.getByRole('button', { name: 'Back to dashboard' }).click()
  await expect(grid).toBeAttached()
}

async function exercise (api, fixture) {
  const [pump, , , skimmer] = fixture.equipment
  const timer = fixture.timer
  const read = async path => (await api.get('/api/' + path, { maxRedirects: 0, timeout: 2000 })).json()
  const post = async (path, data) => {
    const result = await api.post('/api/' + path, { data, maxRedirects: 0, timeout: 5000 })
    expect(result.ok(), path).toBe(true)
  }
  const state = async item => (await read('equipment/' + item.id)).on
  const off = item => post('equipment/' + item.id + '/control', { on: false })
  const settings = await read('settings')
  expect(settings.name).toBe('Fleet 3452')
  expect(settings.capabilities.dev_mode).toBe(true)
  for (const item of [pump, skimmer]) {
    expect(item.name.endsWith(' (Virtual)')).toBe(true)
    expect(await state(item)).toBe(false)
  }
  expect(timer.enable).toBe(false)
  expect(timer.target).toMatchObject({ id: skimmer.id, on: true, duration: 2, revert: true })
  try {
    await post('macros/' + fixture.macros[0].id + '/run', {})
    expect(await state(pump)).toBe(true)
  } finally {
    await off(pump)
  }
  expect(await state(pump)).toBe(false)
  const path = 'timers/' + timer.id
  try {
    const second = String((new Date().getSeconds() + 3) % 60)
    await post(path, { ...timer, enable: true, hour: '*', minute: '*', second })
    const poll = { timeout: 5500, intervals: [100, 200] }
    await expect.poll(() => state(skimmer), poll).toBe(true)
    await expect.poll(() => state(skimmer), poll).toBe(false)
  } finally {
    await post(path, timer)
    if (await state(skimmer)) await off(skimmer)
  }
  expect((await read(path)).enable).toBe(false)
  expect(await state(skimmer)).toBe(false)
}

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
    const verify = process.argv.includes('--verify-grid')
    let fixture
    if (verify) {
      if (!process.argv.includes('--seed')) throw Error('Requires a fresh disposable fixture')
      await checkGrid(page, false)
    }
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
      fixture = await seedFullSmokeConfiguration(api, { fileDrivers: true })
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
    if (verify) {
      await checkGrid(page, true)
      await exercise(page.request, fixture)
    }
    console.log(JSON.stringify({ verify, version: browser.version(), samples, errors }))
  } finally { await browser.close() }
})().catch(e => { console.error(e); process.exitCode = 1 })
