import Story from "../models/Story.js";
import { removeUpload } from "./files.js";

const HOUR = 60 * 60 * 1000;

export const removeExpiredStories = async () => {
  const expired = await Story.find({ expiresAt: { $lte: new Date() } }).lean();
  for (const { _id, picturePath } of expired) {
    await Story.deleteOne({ _id });
    await removeUpload(picturePath);
  }
};

export const startStoryCleanup = () => {
  const run = () => removeExpiredStories().catch((err) => console.error(err));
  run();
  setInterval(run, HOUR).unref();
};
