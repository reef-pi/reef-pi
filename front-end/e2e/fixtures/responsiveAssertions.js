const { expect } = require('@playwright/test')

const THEMES = ['light', 'dark', 'actinic', 'classic']
const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 768, height: 900 },
  { width: 390, height: 844 },
  { width: 320, height: 700 }
]
const MOBILE_WIDTHS = [390, 320]

async function setTheme (page, theme) {
  await page.evaluate(value => window.localStorage.setItem('reefpi.theme', value), theme)
  await page.reload()

  const root = page.locator('html')
  if (theme === 'light') {
    await expect(root).not.toHaveAttribute('data-theme')
  } else {
    await expect(root).toHaveAttribute('data-theme', theme)
  }
}

async function expectNoHorizontalOverflow (page, width) {
  await expect.poll(() => page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth
  }))).toEqual({ clientWidth: width, scrollWidth: width })
}

async function expectMinTapTarget (locator) {
  const box = await locator.boundingBox()
  expect(box, 'target should be visible').not.toBeNull()
  expect(box.width, 'target width').toBeGreaterThanOrEqual(44)
  expect(box.height, 'target height').toBeGreaterThanOrEqual(44)
}

async function expectReducedMotion (page) {
  expect(await page.evaluate(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true)
  const durations = await page.getByTestId('smoke-content-panel').evaluate(element => {
    const style = window.getComputedStyle(element)
    return [style.animationDuration, style.transitionDuration]
      .flatMap(value => value.split(','))
      .map(value => Number.parseFloat(value))
  })
  expect(durations.every(duration => duration === 0)).toBe(true)

  const drawerTrigger = page.getByRole('button', { name: 'More routes' })
  if (await drawerTrigger.isVisible()) {
    await drawerTrigger.click()
    const drawer = page.getByRole('dialog', { name: 'Navigation drawer' })
    await expect(drawer).toBeVisible()
    await expect(drawer).toHaveCSS('animation-name', 'none')
    await page.getByRole('button', { name: 'Close navigation' }).click()
    await expect(drawer).not.toBeVisible()
  }
}

module.exports = {
  THEMES,
  VIEWPORTS,
  MOBILE_WIDTHS,
  setTheme,
  expectNoHorizontalOverflow,
  expectMinTapTarget,
  expectReducedMotion
}
