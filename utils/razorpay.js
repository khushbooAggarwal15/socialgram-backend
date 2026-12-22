import crypto from "crypto";
import env from "../config/env.js";
import { HttpError } from "./http.js";

// An object, so the tests can replace "request" and never contact Razorpay.
export const razorpay = {
  request: async (path, body) => {
    const { keyId, keySecret } = env.razorpay;
    const credentials = Buffer.from(`${keyId}:${keySecret}`).toString("base64");
    const response = await fetch(`https://api.razorpay.com/v1${path}`, {
      method: body ? "POST" : "GET",
      headers: {
        Authorization: `Basic ${credentials}`,
        "Content-Type": "application/json",
      },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(`Razorpay: ${data.error?.description || response.status}`);
    }
    return data;
  },
};

/** Calls Razorpay, and turns any failure into a message for the user. */
export const callRazorpay = async (path, body) => {
  try {
    return await razorpay.request(path, body);
  } catch (err) {
    console.error(err);
    throw new HttpError(
      502,
      "We couldn't reach the payment service. Please try again in a moment."
    );
  }
};

/** Checks that a payment result was signed by Razorpay, not made up. */
export const isSignatureValid = (orderId, paymentId, signature) => {
  const expected = crypto
    .createHmac("sha256", env.razorpay.keySecret)
    .update(`${orderId}|${paymentId}`)
    .digest();
  const received = Buffer.from(signature, "hex");
  return (
    received.length === expected.length &&
    crypto.timingSafeEqual(received, expected)
  );
};
