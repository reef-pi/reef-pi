const { test, expect } = require('@playwright/test')
const { LoginPage } = require('../pages/loginPage')
const { NavBar } = require('../pages/navBar')
const { expectMinTapTarget } = require('../fixtures/responsiveAssertions')

test.use({ storageState: { cookies: [], origins: [] } })

test('sign in loads the shell and enabled tabs', async ({ page }) => {
  const loginPage = new LoginPage(page)
  const navBar = new NavBar(page)

  await loginPage.goto()
  await loginPage.login()
  await navBar.expectShell()

  await expect(navBar.tab('equipment')).toBeVisible()
  await expect(navBar.tab('configuration')).toBeVisible()
  await expect(page.getByText(/Something went wrong|This page could not be shown/)).toHaveCount(0)
})

test('sidebar tooltips anchor next to their trigger icons', async ({ page }) => {
  const loginPage = new LoginPage(page)
  const navBar = new NavBar(page)

  await page.setViewportSize({ width: 1440, height: 900 })
  await loginPage.goto()
  await loginPage.login()
  await navBar.expectShell()
  await navBar.open('equipment')
  await expect(page).toHaveURL(/\/equipment$/)

  // The sidebar opens expanded with labels; tooltips belong to the collapsed icon rail.
  await page.getByRole('button', { name: 'Collapse navigation' }).click()
  const trigger = navBar.tab('equipment').first()

  await trigger.hover()
  const tooltip = page.getByRole('tooltip', { name: 'Equipment' })
  await expect(tooltip).toBeVisible()

  const rects = await page.evaluate(() => {
    const sidebar = document.querySelector('[data-testid="smoke-nav"]')
    const trigger = document.querySelector('[data-testid="smoke-tab-equipment"]')
    const tooltip = document.querySelector('[role="tooltip"]')
    const toObject = rect => ({
      top: rect.top,
      right: rect.right,
      bottom: rect.bottom,
      left: rect.left,
      width: rect.width,
      height: rect.height
    })

    return {
      sidebar: toObject(sidebar.getBoundingClientRect()),
      trigger: toObject(trigger.getBoundingClientRect()),
      tooltip: toObject(tooltip.getBoundingClientRect())
    }
  })

  expect(rects.tooltip.left).toBeGreaterThan(rects.sidebar.right)
  expect(Math.abs(rects.tooltip.top - rects.trigger.top)).toBeLessThanOrEqual(20)
  expect(Math.abs((rects.tooltip.top + rects.tooltip.height / 2) - (rects.trigger.top + rects.trigger.height / 2))).toBeLessThanOrEqual(2)
  expect(Math.abs(rects.tooltip.left - (rects.sidebar.right + 8))).toBeLessThanOrEqual(1)
})

test('sidebar controls meet the 44px tap target', async ({ page }) => {
  const loginPage = new LoginPage(page)
  const navBar = new NavBar(page)

  await page.setViewportSize({ width: 1366, height: 900 })
  await loginPage.goto()
  await loginPage.login()
  await navBar.expectShell()

  const sidebar = page.getByTestId('smoke-nav')
  const status = sidebar.getByRole('region', { name: 'Controller status' })
  await expectMinTapTarget(sidebar.getByRole('button', { name: 'Collapse navigation' }))
  await expectMinTapTarget(status.getByRole('link', { name: /No errors logged|Errors:/ }))

  const details = status.getByText('System details')
  await expectMinTapTarget(details)
  await details.click()
  await expectMinTapTarget(status.getByRole('link', { name: 'API' }))
  await expectMinTapTarget(status.getByRole('link', { name: 'Documentation' }))

  await sidebar.getByRole('button', { name: 'Collapse navigation' }).click()
  await expectMinTapTarget(sidebar.getByRole('button', { name: 'Expand navigation' }))
  await expectMinTapTarget(status.getByRole('link', { name: /No errors logged|Errors:/ }))
})
