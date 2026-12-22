import crypto from "crypto";
import fs from "fs";
import multer from "multer";
import env from "../config/env.js";
import { HttpError } from "../utils/http.js";

const EXTENSIONS = { "image/jpeg": ".jpg", "image/png": ".png" };

fs.mkdirSync(env.uploadsDir, { recursive: true });

const storage = multer.diskStorage({
  destination: env.uploadsDir,
  // A random name stops two uploads called "photo.jpg" overwriting each other.
  filename: (req, file, cb) =>
    cb(null, `${crypto.randomUUID()}${EXTENSIONS[file.mimetype]}`),
});

const upload = multer({
  storage,
  limits: { fileSize: env.maxUploadBytes, files: 1 },
  fileFilter: (req, file, cb) =>
    EXTENSIONS[file.mimetype]
      ? cb(null, true)
      : cb(new HttpError(400, "Only JPG and PNG images are allowed")),
});

export const uploadPicture = upload.single("picture");
