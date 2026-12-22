import mongoose from "mongoose";
import { HttpError } from "../utils/http.js";

/** For router.param(): rejects malformed ids before they reach a query. */
export const validateId = (req, res, next, id) =>
  mongoose.isObjectIdOrHexString(id)
    ? next()
    : next(new HttpError(400, "Invalid id"));
