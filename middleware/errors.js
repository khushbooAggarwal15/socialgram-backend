import multer from "multer";
import env from "../config/env.js";
import { removeUpload, toPicturePath } from "../utils/files.js";
import { HttpError } from "../utils/http.js";

export const notFound = (req, res, next) =>
  next(new HttpError(404, "Route not found"));

const describe = (err) => {
  if (err instanceof HttpError) return [err.status, err.message];
  if (err instanceof multer.MulterError) {
    return err.code === "LIMIT_FILE_SIZE"
      ? [413, `Image must be smaller than ${env.maxUploadBytes / 1024 / 1024} MB`]
      : [400, "We couldn't upload that photo. Please try another one."];
  }
  // Errors from Express itself, such as malformed JSON.
  if (err.expose && err.status) return [err.status, err.message];
  return [500, "Something went wrong. Please try again."];
};

// Express recognises error handlers by their four arguments.
// eslint-disable-next-line no-unused-vars
export const errorHandler = async (err, req, res, next) => {
  // The request failed, so do not keep the picture that came with it.
  await removeUpload(toPicturePath(req.file));

  const [status, message] = describe(err);
  if (status >= 500) console.error(err);
  res.status(status).json({ message });
};
