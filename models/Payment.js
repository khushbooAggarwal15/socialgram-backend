import mongoose from "mongoose";

const paymentSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true, index: true },
    orderId: { type: String, required: true, unique: true },
    paymentId: String,
    amount: { type: Number, required: true }, // in the smallest unit, e.g. paise
    currency: { type: String, required: true },
    isTest: { type: Boolean, default: false },
    status: { type: String, enum: ["created", "paid"], default: "created" },
  },
  { timestamps: true }
);

export default mongoose.model("Payment", paymentSchema);
