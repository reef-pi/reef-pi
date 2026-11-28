const { expect } = require('@playwright/test')
const { expectNoFatalError } = require('../fixtures/e2eAssertions')

const journalFixture = [{
  id: '1',
  name: 'Tank Notes',
  description: 'Daily reef observations',
  unit: 'note'
}]

const journalUsageFixture = {
  historical: [
    { timestamp: 'Jan-01-09:00, 2024', value: 1, comment: 'oldest' },
    { timestamp: 'Jan-01-12:00, 2024', value: 4, comment: 'newest' },
    { timestamp: 'Jan-01-10:00, 2024', value: 2, comment: 'second' },
    { timestamp: 'Jan-01-11:00, 2024', value: 3, comment: 'third' }
  ]
}

class JournalPage {
  constructor (page, navBar) {
    this.page = page
    this.navBar = navBar
  }

  async installApiFixture ({ exposeCapability = true } = {}) {
    let journals = journalFixture.map(journal => ({ ...journal }))
    if (exposeCapability) {
      await this.page.route('**/api/capabilities', async route => {
        const response = await route.fetch()
        const capabilities = await response.json()
        await route.fulfill({ response, json: { ...capabilities, journal: true } })
      })
    }
    await this.page.route('**/api/journal/1/usage', route => route.fulfill({ json: journalUsageFixture }))
    await this.page.route('**/api/journal/1', async route => {
      if (route.request().method() === 'POST') {
        const update = route.request().postDataJSON()
        journals = journals.map(journal => journal.id === '1' ? { ...journal, ...update } : journal)
        await route.fulfill({ json: {} })
        return
      }
      await route.fulfill({ json: journals[0] })
    })
    await this.page.route('**/api/journal', route => route.fulfill({ json: journals }))
  }

  async open () {
    await this.navBar.open('journal')
  }

  async expectSeededEntry () {
    await expect(this.page.getByTestId('smoke-journal-list')).toBeVisible()
    await expect(this.page.getByTestId('smoke-journal-add-toggle')).toBeVisible()
    await expect(this.page.locator('body')).toContainText('Tank Notes')
    await expectNoFatalError(this.page)
  }

  row () {
    return this.page.locator('[data-controller-row="true"]').filter({ hasText: 'Tank Notes' })
  }

  async openSummary () {
    const row = this.row()
    await row.getByText('Tank Notes', { exact: true }).click()
    await expect(row.getByRole('heading', { name: 'Details' })).toBeVisible()
    await expect(row.getByRole('heading', { name: 'Recent entries' })).toBeVisible()
    return row
  }

  async expectNewestThree (row = this.row()) {
    await expect(row).toContainText('Jan-01-12:00, 2024 · 4 note · newest')
    await expect(row).toContainText('Jan-01-11:00, 2024 · 3 note · third')
    await expect(row).toContainText('Jan-01-10:00, 2024 · 2 note · second')
    await expect(row).not.toContainText('oldest')
  }

  async openEditor (row = this.row()) {
    await row.getByRole('button', { name: 'Actions for Tank Notes' }).click()
    await this.page.getByRole('menuitem', { name: 'Edit' }).click()
    await expect(row.locator('form')).toBeVisible()
    await expect(row.locator('[name="name"]')).toHaveValue('Tank Notes')
    return row.locator('form')
  }

  async cancelEditor (row = this.row()) {
    await row.getByTestId('journal-cancel-btn').click()
    await expect(row.locator('form')).toHaveCount(0)
    await expect(row.getByRole('heading', { name: 'Details' })).toBeVisible()
  }
}

module.exports = { JournalPage, journalFixture, journalUsageFixture }
