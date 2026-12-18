// Supplemental click diagnostic for a previously seeded, disposable benchmark daemon.
// Only connect through the local benchmark tunnel. No fixture writes or controller actions.
import { chromium } from 'playwright'
import { PERFORMANCE_ROUTES } from './desktop-runner-core.mjs'

const baseURL = 'http://127.0.0.1:18319'
const browser = await chromium.launch()
try {
  const samples = []
  for (const width of [1280, 390]) {
    const page = await browser.newPage({ baseURL, viewport: { width, height: width === 390 ? 844 : 720 } })
    page.setDefaultTimeout(10000)
    const response = await page.request.post('/auth/signin', { data: { user: 'reef-pi', password: 'reef-pi' } })
    if (!response.ok()) throw new Error('Benchmark sign-in failed')
    const start = performance.now()
    await page.goto('/', { waitUntil: 'domcontentloaded' })
    await page.getByText('Biocube29 Temperature', { exact: false }).first().waitFor()
    const firstChartMs = performance.now() - start
    await page.waitForLoadState('networkidle')
    const routes = []
    for (const route of [...PERFORMANCE_ROUTES.slice(1), PERFORMANCE_ROUTES[0]]) {
      const tab = route.route.slice(1) || 'dashboard'
      const link = page.locator(`#tab-${tab}:visible, [data-testid="smoke-tab-${tab}"]:visible`).first()
      const menu = !await link.isVisible()
      const started = performance.now()
      if (menu) await page.locator('button.navbar-toggler:visible, .reefpi-bottom-tab[aria-expanded]:visible').first().click()
      await page.evaluate(({ route, readiness }) => {
        window.frameTime = null
        document.addEventListener('click', () => {
          const click = performance.now()
          function check () {
            const text = document.body.innerText.toLowerCase()
            if ((window.location.pathname === route || window.location.pathname.startsWith(route + '/')) && readiness.every(anchor => text.includes(anchor.toLowerCase()))) {
              window.frameTime = performance.now() - click
            } else if (performance.now() - click < 9000) window.requestAnimationFrame(check)
          }
          window.requestAnimationFrame(check)
        }, { capture: true, once: true })
      }, { route: route.route, readiness: tab === 'dashboard' ? ['Biocube29 Temperature'] : route.readiness })
      const beforeClick = performance.now()
      await link.click()
      const clickReturnMs = performance.now() - beforeClick
      await page.waitForFunction(() => window.frameTime !== null)
      const actionMs = performance.now() - started
      const eventToFrameMs = await page.evaluate(() => window.frameTime)
      routes.push({ id: route.id, menu, clickReturnMs, eventToFrameMs, actionMs })
      await page.waitForLoadState('networkidle')
    }
    samples.push({ width, firstChartMs, routes })
    await page.close()
  }
  console.log(JSON.stringify(samples, null, 2))
} finally {
  await browser.close()
}
