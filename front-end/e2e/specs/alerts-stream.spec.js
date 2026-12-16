const { test, expect } = require('@playwright/test')
const { NavBar } = require('../pages/navBar')

test('the alert center can open its server-sent event stream', async ({ page }) => {
  const failed = []
  page.on('response', response => {
    if (response.url().includes('/api/alerts') && response.status() >= 400) failed.push(`${response.status()} ${response.url()}`)
  })

  await page.goto('/')
  await new NavBar(page).expectShell()

  // The shell's alert center opens the stream itself; open a second one to check the handshake.
  const opened = await page.evaluate(() => new Promise(resolve => {
    const source = new EventSource('/api/alerts?since=0')
    source.onopen = () => { source.close(); resolve(true) }
    source.onerror = () => { source.close(); resolve(false) }
  }))

  expect(opened).toBe(true)
  expect(failed).toEqual([])
})

test('UX regression: closed alerts stay out of focus order and open alerts contain focus', async ({ page }) => {
  await page.goto('/')
  const bell = page.getByRole('button', { name: /^Alerts/ }).first()
  const drawer = page.getByRole('dialog', { name: 'Alert center' })
  await expect(bell).toBeVisible()
  await expect(drawer).toHaveCount(0)
  await bell.focus()
  await page.keyboard.press('Enter')
  await expect(drawer).toHaveCount(1)
  for (const key of ['Tab', 'Tab', 'Shift+Tab', 'Shift+Tab']) {
    await page.keyboard.press(key)
    await expect.poll(() => drawer.evaluate(el => el.contains(document.activeElement))).toBe(true)
  }
  await page.keyboard.press('Escape')
  await expect(drawer).toHaveCount(0)
  await expect(bell).toBeFocused()
})
