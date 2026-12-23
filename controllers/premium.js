import crypto from "crypto";
import env from "../config/env.js";
import Payment from "../models/Payment.js";
import User from "../models/User.js";
import { asyncHandler, HttpError } from "../utils/http.js";
import { callRazorpay, isSignatureValid } from "../utils/razorpay.js";
import { toOwnUser } from "../utils/users.js";
import { paymentSchema, validate } from "../utils/validation.js";

const DAY = 24 * 60 * 60 * 1000;
const { price, currency, days } = env.premium;

// Real payments when there are keys; otherwise test ones, if switched on.
const mode = () => {
  if (!env.paymentsEnabled) return "off";
  if (env.razorpay) return "razorpay";
  return env.paymentsTestMode ? "test" : "off";
};

export const getPlan = (req, res) =>
  res.json({ price, currency, days, mode: mode() });

export const createOrder = asyncHandler(async (req, res) => {
  if (mode() === "off") {
    throw new HttpError(503, "Payments are not available yet");
  }
  const amount = Math.round(price * 100);
  const isTest = mode() === "test";
  const { id: orderId } = isTest
    ? { id: `test_${crypto.randomUUID()}` }
    : await callRazorpay("/orders", {
        amount,
        currency,
        notes: { userId: req.user.id },
      });
  await Payment.create({
    userId: req.user.id,
    orderId,
    amount,
    currency,
    isTest,
  });
  res.status(201).json({
    orderId,
    amount,
    currency,
    mode: mode(),
    keyId: env.razorpay?.keyId,
  });
});

/** Throws unless Razorpay confirms that the order was really paid. */
const requirePaid = async (payment, { paymentId, signature }) => {
  const failed = new HttpError(400, "We couldn't confirm this payment.");
  if (!paymentId || !signature) throw failed;
  if (!isSignatureValid(payment.orderId, paymentId, signature)) throw failed;

  const path = `/payments/${encodeURIComponent(paymentId)}`;
  const { amount } = payment;
  let details = await callRazorpay(path);
  if (details.status === "authorized") {
    details = await callRazorpay(`${path}/capture`, {
      amount,
      currency: payment.currency,
    });
  }
  if (details.status !== "captured" || details.amount !== amount) throw failed;
};

export const confirmPayment = asyncHandler(async (req, res) => {
  const result = await validate(paymentSchema, req.body);
  const payment = await Payment.findOne({
    orderId: result.orderId,
    userId: req.user.id,
  }).lean();
  if (!payment) throw new HttpError(404, "Payment not found");

  if (payment.status !== "paid") {
    if (!payment.isTest) await requirePaid(payment, result);
    else if (mode() !== "test") throw new HttpError(400, "Test mode is off");

    // Only one of several identical requests gets to add the days.
    const claimed = await Payment.findOneAndUpdate(
      { _id: payment._id, status: "created" },
      { $set: { status: "paid", paymentId: result.paymentId } }
    );
    if (claimed) {
      // Days that are left are kept.
      await User.updateOne(
        { _id: req.user.id },
        [
          {
            $set: {
              premiumUntil: {
                $add: [{ $max: ["$premiumUntil", new Date()] }, days * DAY],
              },
            },
          },
        ],
        { updatePipeline: true }
      );
    }
  }
  const user = await User.findById(req.user.id).lean();
  if (!user) throw new HttpError(401, "Your account no longer exists");
  res.json({
    isPremium: toOwnUser(user).isPremium,
    premiumUntil: user.premiumUntil,
  });
});
