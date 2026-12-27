import '@/env.js'
import express, { Application } from 'express'
import cors from 'cors'
import compression from 'compression'
import helmet from "helmet"

// Middleware
import {globalLimiter} from '@/middleWare/rateLimiter.js'
import authMiddleWare from '@/middleWare/authMiddleware.js'

import healthRoutes from '@/api/routes/healthRoutes.js'
import configRoutes from '@/api/routes/configRoutes.js'
import authRoutes from '@/api/routes/authRoutes.js'
import logRoutes from '@/api/routes/logRoutes.js'
import mediaRoutes from '@/api/routes/mediaRoutes.js'
import mediaTypeRoutes from '@/api/routes/mediaTypeRoutes.js'
import searchRoutes from '@/api/routes/searchRoutes.js'
import apiKeyRoutes from '@/api/routes/apiKeyRoutes.js'
import userRoutes from '@/api/routes/userRoutes.js'
import jobRoutes from '@/api/routes/jobRoutes.js'
import importRoutes from '@/api/routes/importRoutes.js'
import tagRoutes from '@/api/routes/tagRoutes.js'
import collectionRoutes from '@/api/routes/collectionRoutes.js'
import letterRoutes from '@/api/routes/letterRoutes.js'
import activityRoutes from '@/api/routes/activityRoutes.js'
import errorHandler from '@/middleWare/errorHandlerMiddleware.js'
import logger from '@/middleWare/loggingMiddleware.js'
import cookieParser from 'cookie-parser'

const app: Application = express()

// Middleware
app.set('trust proxy', true)

app.use(helmet())
app.use(compression())
app.use(cookieParser())

const allowedOrigins = process.env.ALLOWED_CORS ? process.env.ALLOWED_CORS.split(',') : []
app.use(
    cors({
        origin: allowedOrigins,
        credentials: true,
        exposedHeaders: ["Content-Disposition"]
    })
)

app.use(express.json())

// No userId atp so this checks for ip
app.use(globalLimiter)

app.use(logger)

//ROUTES
const apiRouter = express.Router()

// Public
apiRouter.use('/healthz', healthRoutes)
apiRouter.use('/config', configRoutes)
apiRouter.use('/auth', authRoutes)

// Protected by login
const protectedRouter = express.Router()
protectedRouter.use(authMiddleWare, globalLimiter) // Limit by userId
protectedRouter.use('/logs', logRoutes)
protectedRouter.use('/media', mediaRoutes)
protectedRouter.use('/media-type', mediaTypeRoutes)
protectedRouter.use('/search', searchRoutes)
protectedRouter.use('/api-key', apiKeyRoutes)
protectedRouter.use('/imports', importRoutes)
protectedRouter.use('/users', userRoutes)
protectedRouter.use('/jobs', jobRoutes)
protectedRouter.use('/tags', tagRoutes)
protectedRouter.use('/collections', collectionRoutes)
protectedRouter.use('/letters', letterRoutes)
protectedRouter.use('/activity', activityRoutes)

apiRouter.use('/', protectedRouter)
app.use(apiRouter)

//Error handling
app.use(errorHandler)

export default app