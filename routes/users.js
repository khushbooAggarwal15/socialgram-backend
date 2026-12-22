import express from "express";
import {
  getUser,
  getUserFriends,
  searchUsers,
  toggleFriend,
} from "../controllers/users.js";
import { verifyToken } from "../middleware/auth.js";
import { validateId } from "../middleware/validateId.js";

const router = express.Router();

router.use(verifyToken);
router.param("id", validateId);
router.param("friendId", validateId);

router.get("/search", searchUsers); // must stay above "/:id"
router.get("/:id", getUser);
router.get("/:id/friends", getUserFriends);
router.patch("/:id/:friendId", toggleFriend);

export default router;
