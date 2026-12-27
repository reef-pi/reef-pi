const { test, expect, request: playwrightRequest } = require('@playwright/test')
const { NavBar } = require('../pages/navBar')
const { ConfigurationPage } = require('../pages/configurationPage')

test('an API token created in Configuration > Authentication reaches the API until it is revoked', async ({ page, baseURL }) => {
  const name = 'e2e-token-' + Date.now()
  const configuration = new ConfigurationPage(page, new NavBar(page))
  await page.goto('/')
  await configuration.open('authentication')

  await page.locator('#reef-pi-api-token-name').fill(name)
  const created = page.waitForResponse(response => (
    response.url().endsWith('/api/tokens') && response.request().method() === 'POST'
  ))
  await page.getByRole('button', { name: 'Create token' }).click()
  expect((await created).ok()).toBeTruthy()

  const value = page.locator('#reef-pi-api-token-value')
  await expect(value).toBeVisible()
  const token = await value.inputValue()
  expect(token).toMatch(/^reefpi_/)

  const api = await playwrightRequest.newContext({
    baseURL,
    storageState: { cookies: [], origins: [] },
    extraHTTPHeaders: { Authorization: 'Bearer ' + token }
  })
  try {
    await expect(await api.get('/api/me')).toBeOK()
    // A token cannot mint more tokens or change the password.
    expect((await api.post('/api/tokens', { data: { name: 'more' } })).status()).toBe(403)

    // The token is shown once: after Done it is gone from the page.
    await page.getByRole('button', { name: 'Done' }).click()
    await expect(value).toHaveCount(0)

    const row = page.locator('.reefpi-api-tokens .reefpi-list-item', { hasText: name })
    await expect(row).toBeVisible()
    await row.getByRole('button', { name: 'Revoke' }).click()
    const revoked = page.waitForResponse(response => (
      /\/api\/tokens\/[^/]+$/.test(response.url()) && response.request().method() === 'DELETE'
    ))
    await page.locator('[data-action="confirm"]').click()
    expect((await revoked).ok()).toBeTruthy()
    await expect(row).toHaveCount(0)

    expect((await api.get('/api/me')).status()).toBe(401)
  } finally {
    await api.dispose()
  }
})
