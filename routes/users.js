import express from "express";
import {
  acceptRequest,
  getFriendState,
  removeFriend,
  removeRequest,
  sendRequest,
} from "../controllers/friends.js";
import {
  getSuggestions,
  getUser,
  getUserFriends,
  searchUsers,
  updateUser,
} from "../controllers/users.js";
import { verifyToken } from "../middleware/auth.js";
import { uploadPicture } from "../middleware/upload.js";
import { validateId } from "../middleware/validateId.js";

const router = express.Router();

router.use(verifyToken);
router.param("id", validateId);

// These must stay above "/:id".
router.get("/requests", getFriendState);
router.get("/search", searchUsers);
router.get("/suggestions", getSuggestions);
router.get("/:id", getUser);
router.patch("/:id", uploadPicture, updateUser);
router.get("/:id/friends", getUserFriends);
router.post("/:id/request", sendRequest);
router.delete("/:id/request", removeRequest);
router.post("/:id/accept", acceptRequest);
router.delete("/:id/friend", removeFriend);

export default router;
