import * as yup from "yup";
import { HttpError } from "./http.js";

const requiredText = (label, max = 50) =>
  yup
    .string()
    .trim()
    .required(`${label} is required`)
    .max(max, `${label} must be at most ${max} characters`);

const newEmail = requiredText("Email", 254)
  .lowercase()
  .email("Invalid email");

export const sendCodeSchema = yup.object({ email: newEmail });

export const verifyCodeSchema = yup.object({
  email: newEmail,
  code: yup
    .string()
    .trim()
    .required("Code is required")
    .matches(/^\d{6}$/, "Enter the 6-digit code"),
});

export const registerSchema = yup.object({
  firstName: requiredText("First name"),
  lastName: requiredText("Last name"),
  email: newEmail,
  password: yup
    .string()
    .required("Password is required")
    .min(8, "Password must be at least 8 characters")
    .matches(/[A-Z]/, "Add at least one uppercase letter (A-Z)")
    .matches(/[a-z]/, "Add at least one lowercase letter (a-z)")
    .matches(/\d/, "Add at least one number (0-9)")
    .matches(/[^A-Za-z0-9\s]/, "Add at least one special character, like ! or @")
    .max(72, "Password must be at most 72 characters"), // bcrypt limit
});

export const profileSchema = yup.object({
  firstName: requiredText("First name"),
  lastName: requiredText("Last name"),
  bio: yup
    .string()
    .trim()
    .default("")
    .max(150, "Bio must be at most 150 characters"),
});

export const loginSchema = yup.object({
  email: yup.string().trim().required("Email is required"),
  password: yup.string().required("Password is required"),
});

export const postSchema = yup.object({
  description: yup
    .string()
    .trim()
    .default("")
    .max(2000, "Post must be at most 2000 characters"),
});

export const commentSchema = yup.object({
  text: requiredText("Comment", 500),
});

export const validate = async (schema, data) => {
  try {
    return await schema.validate(data ?? {}, { stripUnknown: true });
  } catch (err) {
    throw new HttpError(400, err.message);
  }
};
