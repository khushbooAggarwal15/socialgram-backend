import { asyncHandler, HttpError } from "../utils/http.js";
import { readToken } from "../utils/session.js";

export const verifyToken = asyncHandler(async (req, res, next) => {
  const [scheme, token] = (req.header("Authorization") || "").split(" ");
  if (scheme !== "Bearer" || !token) throw new HttpError(401, "Please log in");

  req.user = await readToken(token);
  if (!req.user) {
    throw new HttpError(401, "Your session has expired. Please log in again.");
  }
  next();
});
