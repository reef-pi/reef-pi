import { getAction, postAction } from './api'

export const configLoaded = (s) => {
  return ({
    type: 'CAMERA_CONFIG_LOADED',
    payload: s
  })
}

export const latestImageLoaded = (s) => {
  return ({
    type: 'LATEST_IMAGE_LOADED',
    payload: s
  })
}

export const imagesLoaded = (s) => {
  return ({
    type: 'IMAGES_LOADED',
    payload: s
  })
}

export const imagesLoading = () => ({
  type: 'CAMERA_IMAGES_LOADING'
})

export const imagesFailed = (error = true) => ({
  type: 'CAMERA_IMAGES_FAILED',
  payload: error
})

export const captureLoading = () => ({
  type: 'CAMERA_CAPTURE_LOADING'
})

export const captureSucceeded = () => ({
  type: 'CAMERA_CAPTURE_SUCCEEDED'
})

export const captureFailed = (error = true) => ({
  type: 'CAMERA_CAPTURE_FAILED',
  payload: error
})

const imageCaptured = () => ({
  type: 'CAMERA_IMAGE_CAPTURED'
})

export const fetchConfig = () => {
  return getAction(['camera', 'config'], configLoaded)
}

export const updateConfig = (a) => {
  return postAction(['camera', 'config'], a, fetchConfig)
}

export const takeImage = () => {
  return async dispatch => {
    dispatch(captureLoading())
    const captured = await dispatch(postAction(['camera', 'shoot'], {}, imageCaptured))
    if (captured?.type !== 'CAMERA_IMAGE_CAPTURED') {
      return dispatch(captureFailed())
    }

    const images = await dispatch(listImages())
    const latest = await dispatch(getLatestImage())
    if (images?.type !== 'IMAGES_LOADED' || latest?.type !== 'LATEST_IMAGE_LOADED') {
      return dispatch(captureFailed())
    }
    return dispatch(captureSucceeded())
  }
}

// GET /api/camera/latest answers { message: "<image name>" }. The camera page
// reads the name from latest.image.
const toLatestImage = (data) => {
  const image = data?.image ?? data?.message
  return typeof image === 'string' && image !== '' ? { image } : {}
}

export const getLatestImage = () => {
  return getAction(['camera', 'latest'], data => latestImageLoaded(toLatestImage(data)))
}

// GET /api/camera/list answers with an array of image names. The gallery
// works with { name } objects, so turn each name into one.
const toImageItems = (data) => {
  if (!Array.isArray(data)) return []
  return data.map(item => (typeof item === 'string' ? { name: item } : item))
}

export const listImages = () => {
  return async dispatch => {
    dispatch(imagesLoading())
    const result = await dispatch(getAction(['camera', 'list'], data => imagesLoaded(toImageItems(data))))
    if (result?.type === 'IMAGES_LOADED') return result
    return dispatch(imagesFailed())
  }
}
