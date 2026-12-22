import fs from "fs/promises";
import path from "path";
import env from "../config/env.js";

const UPLOAD_PREFIX = "uploads/";

export const toPicturePath = (file) =>
  file ? `${UPLOAD_PREFIX}${file.filename}` : "";

/** Deletes a user upload. Bundled sample images are never touched. */
export const removeUpload = async (picturePath) => {
  if (!picturePath?.startsWith(UPLOAD_PREFIX)) return;
  const file = path.join(env.uploadsDir, path.basename(picturePath));
  await fs.rm(file, { force: true }).catch((err) => console.error(err));
};
