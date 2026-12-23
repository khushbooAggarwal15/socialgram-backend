import express from "express";
import {
  createStory,
  deleteStory,
  getStories,
  getStoryPicture,
  getStoryViewers,
  viewStory,
} from "../controllers/stories.js";
import { verifyToken } from "../middleware/auth.js";
import { uploadStoryPicture } from "../middleware/upload.js";
import { validateId } from "../middleware/validateId.js";

const router = express.Router();

router.param("id", validateId);

// Checks a signed link instead of the session token.
router.get("/:id/picture", getStoryPicture);

router.use(verifyToken);

router.get("/", getStories);
router.post("/", uploadStoryPicture, createStory);
router.post("/:id/view", viewStory);
router.get("/:id/viewers", getStoryViewers);
router.delete("/:id", deleteStory);

export default router;
