import * as yup from "yup";
import { HttpError } from "./http.js";

const requiredText = (label, max = 50) =>
  yup
    .string()
    .trim()
    .required(`${label} is required`)
    .max(max, `${label} must be at most ${max} characters`);

export const registerSchema = yup.object({
  firstName: requiredText("First name"),
  lastName: requiredText("Last name"),
  email: requiredText("Email", 254).lowercase().email("Invalid email"),
  password: yup
    .string()
    .required("Password is required")
    .min(5, "Password must be at least 5 characters")
    .max(72, "Password must be at most 72 characters"), // bcrypt limit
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
