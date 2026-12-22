import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import env from "../config/env.js";
import User from "../models/User.js";
import {
  confirmCode,
  finishVerification,
  requireVerified,
  startVerification,
} from "../utils/emailVerification.js";
import { toPicturePath } from "../utils/files.js";
import { asyncHandler, HttpError } from "../utils/http.js";
import {
  loginSchema,
  registerSchema,
  sendCodeSchema,
  validate,
  verifyCodeSchema,
} from "../utils/validation.js";

const SALT_ROUNDS = 10;

const withoutPassword = (user) => {
  const { password, ...rest } = user.toObject();
  return rest;
};

const emailTaken = () =>
  new HttpError(409, "This email already has an account. Log in, or use another email.");

export const sendCode = asyncHandler(async (req, res) => {
  const { email } = await validate(sendCodeSchema, req.body);
  if (await User.exists({ email })) throw emailTaken();
  res.json({ resendIn: await startVerification(email) });
});

export const verifyCode = asyncHandler(async (req, res) => {
  const { email, code } = await validate(verifyCodeSchema, req.body);
  res.json({ verificationToken: await confirmCode(email, code) });
});

export const register = asyncHandler(async (req, res) => {
  const { password, ...details } = await validate(registerSchema, req.body);
  await requireVerified(details.email, req.get("X-Verification-Token"));

  try {
    const user = await User.create({
      ...details,
      password: await bcrypt.hash(password, SALT_ROUNDS),
      picturePath: toPicturePath(req.file),
    });
    await finishVerification(details.email);
    res.status(201).json(withoutPassword(user));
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

  if (!user || !(await bcrypt.compare(password, user.password))) {
    throw new HttpError(
      401,
      "Sorry, your email or password was incorrect. Please check them and try again."
    );
  }

  const token = jwt.sign({ id: user.id }, env.jwtSecret, {
    expiresIn: env.jwtExpiresIn,
  });
  res.json({ token, user: withoutPassword(user) });
});
