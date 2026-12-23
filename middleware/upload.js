import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import multer from "multer";
import sharp from "sharp";
import env from "../config/env.js";
import { STORY_PREFIX, toDiskPath, UPLOAD_PREFIX } from "../utils/files.js";
import { asyncHandler, HttpError } from "../utils/http.js";

const MIME_TYPES = ["image/jpeg", "image/png"];
const EXTENSIONS = { jpeg: ".jpg", png: ".png" };
const MAX_PIXELS = 50_000_000;
const MAX_SIDE = 2048;

// Kept in memory until it is known to be a picture, so that a cancelled or
// refused upload never leaves a file behind.
const receive = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.maxUploadBytes, files: 1, fields: 20 },
  fileFilter: (req, file, cb) =>
    MIME_TYPES.includes(file.mimetype)
      ? cb(null, true)
      : cb(new HttpError(400, "Only JPG and PNG images are allowed")),
}).single("picture");

/**
 * Draws the picture again. This refuses files that only claim to be pictures,
 * and leaves out hidden details such as where a photo was taken.
 */
const redraw = async (buffer) => {
  try {
    const image = sharp(buffer, { limitInputPixels: MAX_PIXELS });
    const { format } = await image.metadata();
    if (!EXTENSIONS[format]) throw new Error(`Unexpected format: ${format}`);
    const data = await image
      .rotate() // applies the orientation before that detail is dropped
      .resize(MAX_SIDE, MAX_SIDE, { fit: "inside", withoutEnlargement: true })
      .toFormat(format, format === "jpeg" ? { quality: 85 } : {})
      .toBuffer();
    return { data, extension: EXTENSIONS[format] };
  } catch {
    throw new HttpError(400, "We couldn't read that photo. Please try another one.");
  }
};

const save = (prefix) =>
  asyncHandler(async (req, res, next) => {
    if (req.file) {
      const { data, extension } = await redraw(req.file.buffer);
      const picturePath = `${prefix}${crypto.randomUUID()}${extension}`;
      const file = toDiskPath(picturePath);
      await fs.mkdir(path.dirname(file), { recursive: true });
      // Set first, so that the error handler also removes a half-written file.
      req.file = { picturePath };
      await fs.writeFile(file, data);
    }
    next();
  });

export const uploadPicture = [receive, save(UPLOAD_PREFIX)];
export const uploadStoryPicture = [receive, save(STORY_PREFIX)];
