import express from "express";
import {
  addComment,
  createPost,
  deletePost,
  getExplorePosts,
  getFeedPosts,
  getUserPosts,
  likePost,
} from "../controllers/posts.js";
import { verifyToken } from "../middleware/auth.js";
import { uploadPicture } from "../middleware/upload.js";
import { validateId } from "../middleware/validateId.js";

const router = express.Router();

router.use(verifyToken);
router.param("id", validateId);
router.param("userId", validateId);

router.get("/", getFeedPosts);
router.get("/explore", getExplorePosts);
router.post("/", uploadPicture, createPost);
router.get("/:userId/posts", getUserPosts);
router.patch("/:id/like", likePost);
router.post("/:id/comments", addComment);
router.delete("/:id", deletePost);

export default router;
