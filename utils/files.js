import fs from "fs/promises";
import path from "path";
import env from "../config/env.js";

export const UPLOAD_PREFIX = "uploads/";
export const STORY_PREFIX = "stories/";

const FOLDERS = {
  [UPLOAD_PREFIX]: env.uploadsDir, // public
  [STORY_PREFIX]: env.storiesDir, // only through utils/storyPicture.js
};

export const toPicturePath = (file) => file?.picturePath ?? "";

/** Where a user upload is stored, or null for anything else. */
export const toDiskPath = (picturePath) => {
  const prefix = Object.keys(FOLDERS).find((item) =>
    picturePath?.startsWith(item)
  );
  return prefix ? path.join(FOLDERS[prefix], path.basename(picturePath)) : null;
};

/** Deletes a user upload. Bundled sample images are never touched. */
export const removeUpload = async (picturePath) => {
  const file = toDiskPath(picturePath);
  if (!file) return;
  await fs.rm(file, { force: true }).catch((err) => console.error(err));
};
