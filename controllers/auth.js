import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import env from "../config/env.js";
import User from "../models/User.js";
import { toPicturePath } from "../utils/files.js";
import { asyncHandler, HttpError } from "../utils/http.js";
import { loginSchema, registerSchema, validate } from "../utils/validation.js";

const SALT_ROUNDS = 10;

const withoutPassword = (user) => {
  const { password, ...rest } = user.toObject();
  return rest;
};

export const register = asyncHandler(async (req, res) => {
  const { password, ...details } = await validate(registerSchema, req.body);

  try {
    const user = await User.create({
      ...details,
      password: await bcrypt.hash(password, SALT_ROUNDS),
      picturePath: toPicturePath(req.file),
    });
    res.status(201).json(withoutPassword(user));
  } catch (err) {
    if (err.code === 11000) {
      throw new HttpError(409, "An account with this email already exists");
    }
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
    throw new HttpError(401, "Incorrect email or password");
  }

  const token = jwt.sign({ id: user.id }, env.jwtSecret, {
    expiresIn: env.jwtExpiresIn,
  });
  res.json({ token, user: withoutPassword(user) });
});
