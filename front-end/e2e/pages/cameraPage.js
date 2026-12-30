const { expect } = require('@playwright/test')
const { expectNoFatalError } = require('../fixtures/e2eAssertions')

class CameraPage {
  constructor (page, navBar) {
    this.page = page
    this.navBar = navBar
  }

  async installApiFixture ({
    exposeCapability = true,
    imageFailures = 0,
    captureFailures = 0,
    imageResponseGate,
    images = [],
    enable = true,
    motion
  } = {}) {
    let remainingImageFailures = imageFailures
    let remainingCaptureFailures = captureFailures
    let captured = false
    if (exposeCapability) {
      await this.page.route('**/api/capabilities', async route => {
        const response = await route.fetch()
        const capabilities = await response.json()
        await route.fulfill({ response, json: { ...capabilities, camera: true } })
      })
    }
    await this.page.route('**/api/camera/config', route => route.fulfill({
      json: {
        enable,
        tick_interval: 60,
        capture_flags: '',
        image_directory: '',
        upload: false,
        ...(motion ? { motion } : {})
      }
    }))
    // The controller lists images as an array of names.
    const imageNames = images.map(image => (typeof image === 'string' ? image : image.name))
    await this.page.route('**/api/camera/list', async route => {
      if (imageResponseGate) await imageResponseGate
      if (remainingImageFailures > 0) {
        remainingImageFailures -= 1
        await route.fulfill({ status: 500, body: 'camera image list failed' })
        return
      }
      await route.fulfill({ json: captured ? ['captured.gif'] : imageNames })
    })
    await this.page.route('**/api/camera/shoot', async route => {
      if (remainingCaptureFailures > 0) {
        remainingCaptureFailures -= 1
        await route.fulfill({ status: 500, body: 'camera capture failed' })
        return
      }
      captured = true
      await route.fulfill({ json: {} })
    })
    this.latestRequests = 0
    await this.page.route('**/api/camera/latest', route => {
      this.latestRequests += 1
      return route.fulfill({ json: { message: captured ? 'captured.gif' : 'latest.gif' } })
    })
    await this.page.route('**/images/**', route => route.fulfill({
      contentType: 'image/gif',
      body: Buffer.from('R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=', 'base64')
    }))
  }

  async open () {
    await this.navBar.open('camera')
  }

  async expectLandingState () {
    await expect(this.page.getByTestId('smoke-camera-root')).toBeVisible()
    await expect(this.page.getByTestId('smoke-camera-config-toggle')).toBeVisible()
    await expect(this.page.getByTestId('smoke-camera-empty')).toBeVisible()
    await expectNoFatalError(this.page)
  }

  async expectImageFailureAndRetry (afterFailure = async () => {}) {
    await expect(this.page.getByTestId('camera-images-error')).toBeVisible()
    await afterFailure()
    await this.page.getByTestId('camera-images-retry').click()
    await expect(this.page.getByTestId('smoke-camera-empty')).toBeVisible()
    await expect(this.page.getByTestId('camera-images-error')).toHaveCount(0)
    await expectNoFatalError(this.page)
  }

  async captureWithRetry (afterFailure = async () => {}) {
    const capture = this.page.getByTestId('smoke-camera-capture')
    await capture.click()
    await expect(capture).toContainText('Retry capture')
    await expect(this.page.locator('.reefpi-camera__capture-error')).toBeVisible()
    await afterFailure()
    await capture.click()
    await expect(this.page.getByTestId('smoke-camera-list')).toBeVisible()
    await expect(this.page.getByTestId('camera-latest-preview').locator('img')).toHaveAttribute('src', '/images/captured.gif')
    await expect(capture).toContainText('Take Photo')
    await expectNoFatalError(this.page)
  }
}

module.exports = { CameraPage }
