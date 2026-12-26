import express from 'express'
import {
  getMedias,
  createNewMedia,
  updateExistingMedia,
  deleteExistingMedia,
  createMediaAndLog,
  getMediaChildren,
  refreshMedia,
  bulkRefreshMedia,
  proxyMediaImage,
} from '@/api/controllers/mediaController.js'

const router = express.Router()

// Get all medias for the user
router.get('/', getMedias)

// create new media
router.post('/', createNewMedia)

// create a new media when user wants to log things that they've searched
router.put('/media-log', createMediaAndLog)

// authenticated cover image proxy (must precede /:id routes)
router.get('/image-proxy', proxyMediaImage)

// get children of media
router.get('/:id/children', getMediaChildren)

// bulk refresh media from providers (must precede /:id routes)
router.post('/refresh', bulkRefreshMedia)

// refresh media from provider
router.post('/:id/refresh', refreshMedia)

// update media by id
router.put('/:id', updateExistingMedia)

// delete media by id
router.delete('/:id', deleteExistingMedia)


export default router
