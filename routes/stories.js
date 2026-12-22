import express from "express";
import {
  createStory,
  deleteStory,
  getStories,
  getStoryViewers,
  viewStory,
} from "../controllers/stories.js";
import { verifyToken } from "../middleware/auth.js";
import { uploadPicture } from "../middleware/upload.js";
import { validateId } from "../middleware/validateId.js";

const router = express.Router();

router.use(verifyToken);
router.param("id", validateId);

router.get("/", getStories);
router.post("/", uploadPicture, createStory);
router.post("/:id/view", viewStory);
router.get("/:id/viewers", getStoryViewers);
router.delete("/:id", deleteStory);

export default router;
