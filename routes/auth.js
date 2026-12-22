import express from "express";
import { login, register } from "../controllers/auth.js";
import { uploadPicture } from "../middleware/upload.js";

const router = express.Router();

router.post("/register", uploadPicture, register);
router.post("/login", login);

export default router;
