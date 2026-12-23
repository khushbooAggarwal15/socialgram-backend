import express from "express";
import {
  forgotPassword,
  login,
  register,
  requireSignupToken,
  resetPassword,
  sendCode,
  verifyCode,
} from "../controllers/auth.js";
import {
  accountLimit,
  loginLimits,
  sendCodeLimit,
  verifyCodeLimit,
} from "../middleware/rateLimit.js";
import { uploadPicture } from "../middleware/upload.js";

const router = express.Router();

router.post("/send-code", sendCodeLimit, sendCode);
router.post("/verify-code", verifyCodeLimit, verifyCode);
router.post(
  "/register",
  accountLimit,
  requireSignupToken,
  uploadPicture,
  register
);
router.post("/login", loginLimits, login);
router.post("/forgot-password", sendCodeLimit, forgotPassword);
router.post("/reset-password", accountLimit, resetPassword);

export default router;
