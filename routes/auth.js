import express from "express";
import {
  forgotPassword,
  login,
  register,
  resetPassword,
  sendCode,
  verifyCode,
} from "../controllers/auth.js";
import { uploadPicture } from "../middleware/upload.js";

const router = express.Router();

router.post("/send-code", sendCode);
router.post("/verify-code", verifyCode);
router.post("/register", uploadPicture, register);
router.post("/login", login);
router.post("/forgot-password", forgotPassword);
router.post("/reset-password", resetPassword);

export default router;
