import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { HttpError } from "../utils/http.js";

const MINUTE = 60 * 1000;

const createLimit = (minutes, limit, options) =>
  rateLimit({
    windowMs: minutes * MINUTE,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => ipKeyGenerator(req.ip),
    handler: (req, res, next) =>
      next(new HttpError(429, "Too many attempts. Please try again later.")),
    ...options,
  });

// Only failed logins count. The limit for one account is tied to the address
// that is guessing, so that nobody can lock somebody else out.
export const loginLimits = [
  createLimit(15, 50, { skipSuccessfulRequests: true }),
  createLimit(15, 10, {
    skipSuccessfulRequests: true,
    keyGenerator: (req) => {
      const email = String(req.body?.email).trim().toLowerCase().slice(0, 254);
      return `${ipKeyGenerator(req.ip)}|${email}`;
    },
  }),
];

export const sendCodeLimit = createLimit(60, 20);
export const verifyCodeLimit = createLimit(15, 30);
export const accountLimit = createLimit(60, 30);

/** Needs verifyToken first. */
export const commentLimit = createLimit(1, 20, {
  keyGenerator: (req) => req.user.id,
});
