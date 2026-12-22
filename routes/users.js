import express from "express";
import {
  getSuggestions,
  getUser,
  getUserFriends,
  searchUsers,
  toggleFriend,
  updateUser,
} from "../controllers/users.js";
import { verifyToken } from "../middleware/auth.js";
import { uploadPicture } from "../middleware/upload.js";
import { validateId } from "../middleware/validateId.js";

const router = express.Router();

router.use(verifyToken);
router.param("id", validateId);
router.param("friendId", validateId);

// These two must stay above "/:id".
router.get("/search", searchUsers);
router.get("/suggestions", getSuggestions);
router.get("/:id", getUser);
router.patch("/:id", uploadPicture, updateUser);
router.get("/:id/friends", getUserFriends);
router.patch("/:id/:friendId", toggleFriend);

export default router;
