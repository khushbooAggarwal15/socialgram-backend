import crypto from "crypto";
import env from "../config/env.js";
import EmailVerification from "../models/EmailVerification.js";
import { HttpError } from "./http.js";
import { sendVerificationCode } from "./mailer.js";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const CODE_MINUTES = 10;
const TOKEN_LIFETIME = 30 * MINUTE;
const RESEND_DELAY = MINUTE;
const MAX_ATTEMPTS = 5;
const MAX_SENDS_PER_HOUR = 5;

const hash = (email, secret) =>
  crypto
    .createHmac("sha256", env.jwtSecret)
    .update(`${email}:${secret}`)
    .digest("hex");

const tooSoon = (seconds) =>
  new HttpError(429, `Please wait ${seconds} seconds before asking for another code.`);

/**
 * Emails a new code; `purpose` is "signup" or "reset". Returns how many seconds to wait before a
 * resend.
 */
export const startVerification = async (email, purpose) => {
  const now = Date.now();
  const previous = await EmailVerification.findOne({ email });

  const wait = previous ? +previous.lastSentAt + RESEND_DELAY - now : 0;
  if (wait > 0) throw tooSoon(Math.ceil(wait / 1000));

  const sameWindow = previous && now - previous.windowStartedAt < HOUR;
  const sentInWindow = sameWindow ? previous.sentInWindow : 0;
  if (sentInWindow >= MAX_SENDS_PER_HOUR) {
    throw new HttpError(429, "You've asked for too many codes. Please try again in an hour.");
  }

  const code = String(crypto.randomInt(1_000_000)).padStart(6, "0");
  try {
    // Matching on lastSentAt lets only one of two simultaneous requests win.
    await EmailVerification.updateOne(
      { email, lastSentAt: previous?.lastSentAt ?? null },
      {
        $set: {
          codeHash: hash(email, code),
          codeExpiresAt: now + CODE_MINUTES * MINUTE,
          attempts: 0,
          lastSentAt: now,
          windowStartedAt: sameWindow ? previous.windowStartedAt : now,
          sentInWindow: sentInWindow + 1,
          expiresAt: now + HOUR,
        },
      },
      { upsert: true }
    );
  } catch (err) {
    if (err.code === 11000) throw tooSoon(RESEND_DELAY / 1000);
    throw err;
  }

  try {
    await sendVerificationCode(email, code, CODE_MINUTES, purpose);
  } catch (err) {
    console.error(err);
    // Nothing arrived, so let the user try again straight away.
    await EmailVerification.updateOne(
      { email },
      { $set: { lastSentAt: 0 }, $inc: { sentInWindow: -1 } }
    );
    throw new HttpError(502, "We couldn't send your code. Please try again in a moment.");
  }
  return RESEND_DELAY / 1000;
};

/** Checks a code. Returns the token that proves the owner of this email did it. */
export const confirmCode = async (email, code) => {
  // Counting the attempt first keeps parallel guesses within the limit.
  const record = await EmailVerification.findOneAndUpdate(
    {
      email,
      codeExpiresAt: { $gt: Date.now() },
      attempts: { $lt: MAX_ATTEMPTS },
    },
    { $inc: { attempts: 1 } }
  );
  if (!record) {
    throw new HttpError(400, "This code has expired. Tap Resend code to get a new one.");
  }
  if (record.codeHash !== hash(email, code)) {
    throw new HttpError(400, "That code isn't right. Please check it and try again.");
  }

  const token = crypto.randomBytes(32).toString("hex");
  await EmailVerification.updateOne(
    { email },
    {
      $set: {
        tokenHash: hash(email, token),
        tokenExpiresAt: Date.now() + TOKEN_LIFETIME,
      },
      $unset: { codeHash: 1, codeExpiresAt: 1 },
    }
  );
  return token;
};

export const requireVerified = async (email, token) => {
  const verified =
    token &&
    (await EmailVerification.exists({
      email,
      tokenHash: hash(email, token),
      tokenExpiresAt: { $gt: Date.now() },
    }));
  if (!verified) {
    throw new HttpError(403, "Please confirm your email again to continue.");
  }
};

export const finishVerification = (email) =>
  EmailVerification.deleteOne({ email });
