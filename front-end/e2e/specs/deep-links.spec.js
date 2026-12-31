const { test, expect } = require('@playwright/test')
const { NavBar } = require('../pages/navBar')

test('deep links and reloads of in-app routes load the app shell', async ({ page }) => {
  const navBar = new NavBar(page)

  for (const path of ['/configuration/errors', '/equipment', '/timers']) {
    const response = await page.goto(path)
    expect(response.status(), `GET ${path}`).toBe(200)
    await navBar.expectShell()
    await expect(page).toHaveURL(new RegExp(`${path}$`))

    await page.reload()
    await navBar.expectShell()
    await expect(page.getByText(/Something went wrong|This page could not be shown/)).toHaveCount(0)
  }
})

test('server-owned paths still return 404 for unknown resources', async ({ request }) => {
  expect((await request.get('/assets/does-not-exist.js')).status()).toBe(404)
})

test('UX regression: compact navigation restores focus and fits direct routes', async ({ page }) => {
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    await page.goto('/equipment')
    const more = page.getByRole('button', { name: 'More routes' })
    await more.focus()
    await page.keyboard.press('Enter')
    const drawer = page.getByRole('dialog', { name: 'Navigation drawer' })
    await expect(drawer).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(more).toBeFocused()
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(0)
  }
})

test('UX regression: desktop active link follows the URL on the first frame', async ({ page }) => {
  await page.goto('/equipment')
  const timers = page.getByTestId('smoke-tab-timers')
  await expect(timers).toBeVisible()
  await timers.evaluate(link => {
    link.addEventListener('click', () => {
      window.firstRouteFrame = new Promise(resolve => {
        window.requestAnimationFrame(() => resolve({
          path: window.location.pathname,
          current: link.getAttribute('aria-current')
        }))
      })
    }, { once: true })
  })
  await timers.click()
  expect(await page.evaluate(() => window.firstRouteFrame)).toEqual({ path: '/timers', current: 'page' })
  await page.goBack()
  await expect(page.getByTestId('smoke-tab-equipment')).toHaveAttribute('aria-current', 'page')
})
