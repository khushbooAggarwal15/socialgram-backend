import express from "express";
import {
  getConversations,
  getMessages,
  markRead,
  sendMessage,
} from "../controllers/messages.js";
import { verifyToken } from "../middleware/auth.js";
import { validateId } from "../middleware/validateId.js";

const router = express.Router();

router.use(verifyToken);
router.param("userId", validateId);

router.get("/", getConversations);
router.get("/:userId", getMessages);
router.post("/:userId", sendMessage);
router.post("/:userId/read", markRead);

export default router;
