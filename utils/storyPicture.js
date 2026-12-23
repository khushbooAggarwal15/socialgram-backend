import crypto from "crypto";
import env from "../config/env.js";

const HOUR = 60 * 60 * 1000;

const sign = (storyId, expires) =>
  crypto
    .createHmac("sha256", env.jwtSecret)
    .update(`story-picture:${storyId}:${expires}`)
    .digest("hex");

/**
 * A link that works for one to two hours. An <img> cannot send the session
 * token, so the link itself proves that the person was allowed to see it.
 * It changes once an hour, which lets browsers cache the picture.
 */
export const toPictureUrl = (storyId) => {
  const expires = (Math.ceil(Date.now() / HOUR) + 1) * HOUR;
  return `/stories/${storyId}/picture?expires=${expires}&signature=${sign(storyId, expires)}`;
};

export const isPictureLinkValid = (storyId, { expires, signature }) => {
  if (typeof expires !== "string" || typeof signature !== "string") return false;
  if (!(Number(expires) > Date.now())) return false;
  const expected = Buffer.from(sign(storyId, expires));
  const received = Buffer.from(signature);
  return (
    received.length === expected.length &&
    crypto.timingSafeEqual(received, expected)
  );
};
