import express from "express"
import { getRecentActivity } from "@/api/controllers/activityController.js"

const router = express.Router()

router.get("/recent", getRecentActivity)

export default router
