import express from "express"
import {
  getLogs,
  createNewLog,
  updateExistingLog,
  deleteExistingLog,
  createLogEntry,
  updateLogEntry,
  deleteLogEntry,
  reassignLogMedia,
} from "@/api/controllers/logControllers.js"

const router = express.Router()

// Get all logs for user
router.get("/", getLogs)

// Create new log tied to user (need mediaId)
router.post("/", createNewLog)

// Update log (need logId)
router.put("/:id", updateExistingLog)

// Delete log
router.delete("/:id", deleteExistingLog)

// Reassign a log to another media item (e.g. fixing a mismatched import)
router.post("/:id/reassign", reassignLogMedia)

// Entries of a log (one dated read, watch, listen or play)
router.post("/:id/entries", createLogEntry)
router.put("/:id/entries/:entryId", updateLogEntry)
router.delete("/:id/entries/:entryId", deleteLogEntry)

export default router
