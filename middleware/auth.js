import jwt from "jsonwebtoken";
import env from "../config/env.js";
import { HttpError } from "../utils/http.js";

export const verifyToken = (req, res, next) => {
  const [scheme, token] = (req.header("Authorization") || "").split(" ");
  if (scheme !== "Bearer" || !token) {
    return next(new HttpError(401, "Please log in"));
  }

  try {
    req.user = jwt.verify(token, env.jwtSecret);
    next();
  } catch {
    next(new HttpError(401, "Your session has expired. Please log in again."));
  }
};
