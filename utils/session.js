import jwt from "jsonwebtoken";
import env from "../config/env.js";
import User from "../models/User.js";

export const createToken = (userId) =>
  jwt.sign({ id: userId }, env.jwtSecret, { expiresIn: env.jwtExpiresIn });

/** Returns what a token holds, or null if it is not (or no longer) valid. */
export const readToken = async (token) => {
  let session;
  try {
    session = jwt.verify(token, env.jwtSecret);
  } catch {
    return null;
  }
  const user = await User.findById(session.id)
    .select("+passwordChangedAt")
    .lean();
  if (!user) return null;
  // Tokens only know the second in which they were made.
  const changedAt = Math.floor((user.passwordChangedAt ?? 0) / 1000);
  return session.iat < changedAt ? null : session;
};
