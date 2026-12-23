import bcrypt from "bcrypt";
import User from "../models/User.js";
import {
  confirmCode,
  finishVerification,
  getVerifiedEmail,
  requireVerified,
  startVerification,
} from "../utils/emailVerification.js";
import { toPicturePath } from "../utils/files.js";
import { asyncHandler, HttpError } from "../utils/http.js";
import { disconnectUser } from "../utils/realtime.js";
import { createToken } from "../utils/session.js";
import { toOwnUser } from "../utils/users.js";
import {
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  sendCodeSchema,
  validate,
  verifyCodeSchema,
} from "../utils/validation.js";

const SALT_ROUNDS = 10;

// Compared when there is no account, so that the reply takes as long as usual.
const UNUSED_HASH = bcrypt.hashSync("no account", SALT_ROUNDS);

const emailTaken = () =>
  new HttpError(409, "This email already has an account. Log in, or use another email.");

export const sendCode = asyncHandler(async (req, res) => {
  const { email } = await validate(sendCodeSchema, req.body);
  const isUseless = Boolean(await User.exists({ email }));
  res.json(
    await startVerification({ email, purpose: "signup", ip: req.ip, isUseless })
  );
});

// Older accounts may have been saved with capital letters in the email.
const findByEmail = (email) =>
  User.findOne({ email }).collation({ locale: "en", strength: 2 });

export const forgotPassword = asyncHandler(async (req, res) => {
  const { email } = await validate(sendCodeSchema, req.body);
  const isUseless = !(await findByEmail(email));
  res.json(
    await startVerification({ email, purpose: "reset", ip: req.ip, isUseless })
  );
});

export const resetPassword = asyncHandler(async (req, res) => {
  const { email, password } = await validate(resetPasswordSchema, req.body);
  await requireVerified(email, req.get("X-Verification-Token"), "reset");
  const user = await findByEmail(email);
  if (!user) {
    throw new HttpError(404, "We couldn't find an account with this email.");
  }

  user.password = await bcrypt.hash(password, SALT_ROUNDS);
  // Whoever knew the old password is logged out everywhere.
  user.passwordChangedAt = new Date();
  await user.save();
  await finishVerification(email);
  disconnectUser(user.id);
  res.status(204).end();
});

export const verifyCode = asyncHandler(async (req, res) => {
  const request = await validate(verifyCodeSchema, req.body);
  res.json({ verificationToken: await confirmCode(request) });
});

/** Runs before the upload, so strangers cannot make the server handle files. */
export const requireSignupToken = asyncHandler(async (req, res, next) => {
  await getVerifiedEmail(req.get("X-Verification-Token"), "signup");
  next();
});

export const register = asyncHandler(async (req, res) => {
  const { password, ...details } = await validate(registerSchema, req.body);
  await requireVerified(
    details.email,
    req.get("X-Verification-Token"),
    "signup"
  );

  try {
    const user = await User.create({
      ...details,
      password: await bcrypt.hash(password, SALT_ROUNDS),
      picturePath: toPicturePath(req.file),
    });
    await finishVerification(details.email);
    res.status(201).json(toOwnUser(user.toObject()));
  } catch (err) {
    if (err.code === 11000) throw emailTaken();
    throw err;
  }
});

export const login = asyncHandler(async (req, res) => {
  const { email, password } = await validate(loginSchema, req.body);

  // Older accounts may have been saved with capital letters in the email.
  const user = await User.findOne({
    email: { $in: [email, email.toLowerCase()] },
  }).select("+password");

  const isCorrect = await bcrypt.compare(password, user?.password ?? UNUSED_HASH);
  if (!user || !isCorrect) {
    throw new HttpError(
      401,
      "Sorry, your email or password was incorrect. Please check them and try again."
    );
  }

  res.json({ token: createToken(user.id), user: toOwnUser(user.toObject()) });
});
