import crypto from "crypto";
import env from "../config/env.js";
import EmailVerification from "../models/EmailVerification.js";
import { HttpError } from "./http.js";
import { sendAccountNotice, sendVerificationCode } from "./mailer.js";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const CODE_MINUTES = 10;
const TOKEN_LIFETIME = 30 * MINUTE;
const RESEND_DELAY = MINUTE;
const MAX_ATTEMPTS = 5;
const MAX_SENDS_PER_HOUR = 5; // from one network address
const MAX_SENDS_PER_EMAIL = 15; // from everywhere, in an hour

const hash = (...parts) =>
  crypto.createHmac("sha256", env.jwtSecret).update(parts.join(":")).digest("hex");

const tooSoon = (seconds) =>
  new HttpError(429, `Please wait ${seconds} seconds before asking for another code.`);

const checkLimits = async (email, client, now) => {
  const recent = await EmailVerification.find({
    email,
    createdAt: { $gt: now - HOUR },
  })
    .sort({ createdAt: -1 })
    .lean();
  const own = recent.filter((item) => item.client === client);

  const wait = own.length > 0 ? +own[0].createdAt + RESEND_DELAY - now : 0;
  if (wait > 0) throw tooSoon(Math.ceil(wait / 1000));
  if (own.length >= MAX_SENDS_PER_HOUR || recent.length >= MAX_SENDS_PER_EMAIL) {
    throw new HttpError(429, "You've asked for too many codes. Please try again in an hour.");
  }
};

/**
 * Emails a code; `purpose` is "signup" or "reset". With `isUseless`, the email
 * explains why no code is needed instead. The reply is the same either way, so
 * it does not tell a stranger who has an account.
 */
export const startVerification = async ({ email, purpose, ip, isUseless }) => {
  const now = Date.now();
  const client = hash("client", ip);
  await checkLimits(email, client, now);

  const requestId = crypto.randomUUID();
  const code = String(crypto.randomInt(1_000_000)).padStart(6, "0");
  try {
    await EmailVerification.create({
      requestId,
      email,
      purpose,
      client,
      slot: hash("slot", email, client, Math.floor(now / RESEND_DELAY)),
      codeHash: isUseless ? undefined : hash("code", requestId, code),
      codeExpiresAt: now + CODE_MINUTES * MINUTE,
      createdAt: now,
      expiresAt: now + HOUR,
    });
  } catch (err) {
    if (err.code === 11000) throw tooSoon(RESEND_DELAY / 1000);
    throw err;
  }

  try {
    if (isUseless) await sendAccountNotice(email, purpose);
    else await sendVerificationCode(email, code, CODE_MINUTES, purpose);
  } catch (err) {
    console.error(err);
    // Nothing arrived, so let the user try again straight away.
    await EmailVerification.deleteOne({ requestId });
    throw new HttpError(502, "We couldn't send your code. Please try again in a moment.");
  }
  return { requestId, resendIn: RESEND_DELAY / 1000 };
};

/** Checks a code. Returns the token that proves the owner of this email did it. */
export const confirmCode = async ({ requestId, email, code }) => {
  // Counting the attempt first keeps parallel guesses within the limit.
  const record = await EmailVerification.findOneAndUpdate(
    {
      requestId,
      email,
      codeExpiresAt: { $gt: Date.now() },
      attempts: { $lt: MAX_ATTEMPTS },
    },
    { $inc: { attempts: 1 } }
  );
  if (!record) {
    throw new HttpError(400, "This code has expired. Tap Resend code to get a new one.");
  }
  if (record.codeHash !== hash("code", requestId, code)) {
    throw new HttpError(400, "That code isn't right. Please check it and try again.");
  }

  const token = crypto.randomBytes(32).toString("hex");
  await EmailVerification.updateOne(
    { requestId },
    {
      $set: {
        tokenHash: hash("token", token),
        tokenExpiresAt: Date.now() + TOKEN_LIFETIME,
      },
      $unset: { codeHash: 1, codeExpiresAt: 1 },
    }
  );
  return token;
};

const notVerified = () =>
  new HttpError(403, "Please confirm your email again to continue.");

/** Returns the email address that a token was given for. */
export const getVerifiedEmail = async (token, purpose) => {
  const record =
    token &&
    (await EmailVerification.findOne({
      tokenHash: hash("token", token),
      purpose,
      tokenExpiresAt: { $gt: Date.now() },
    }).lean());
  if (!record) throw notVerified();
  return record.email;
};

export const requireVerified = async (email, token, purpose) => {
  if ((await getVerifiedEmail(token, purpose)) !== email) throw notVerified();
};

export const finishVerification = (email) =>
  EmailVerification.deleteMany({ email });
