const { expect } = require('@playwright/test')

async function expectNoFatalError (page) {
  await expect(page.getByText(/Something went wrong|This page could not be shown/)).toHaveCount(0)
}

async function expectBodyText (page, values) {
  const body = page.locator('body')
  for (const value of values) {
    await expect(body).toContainText(value)
  }
  await expectNoFatalError(page)
}

async function dismissAlertCenter (page) {
  const close = page.getByRole('button', { name: 'Close alert center' }).first()
  if (await close.isVisible()) {
    await page.keyboard.press('Escape')
  }
}

async function expectValidationVisible (page) {
  const fieldValidation = page.locator('.invalid-feedback:visible, .is-invalid:visible, .alert-danger:visible').first()
  if (await fieldValidation.isVisible()) {
    await expect(fieldValidation).toBeVisible()
    await dismissAlertCenter(page)
    await expectNoFatalError(page)
    return
  }

  // Errors sent to the alert center are only visible after opening the drawer.
  const bell = page.getByRole('button', { name: /^Alerts/ }).first()
  if (await bell.isVisible() && await bell.getAttribute('aria-expanded') === 'false') {
    await bell.click()
  }
  await expect(page.getByText(/Failed to create|cannot be empty|is required|select one entry|HTTP 500/i).first()).toBeVisible()
  await dismissAlertCenter(page)
  await expectNoFatalError(page)
}

async function confirmDialog (page) {
  const dialog = page.locator('.reefpi-dialog')
  await expect(dialog).toBeVisible()
  await dialog.locator('button[data-action="confirm"]').click()
  await expect(dialog).toHaveCount(0)
}

module.exports = {
  confirmDialog,
  expectNoFatalError,
  expectBodyText,
  dismissAlertCenter,
  expectValidationVisible
}
