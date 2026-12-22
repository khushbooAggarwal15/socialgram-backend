import mongoose from "mongoose";

/** Tracks one email address while its owner is signing up. */
const emailVerificationSchema = new mongoose.Schema({
  email: { type: String, required: true, unique: true },
  // Only hashes are stored, so a database leak does not reveal live codes.
  codeHash: String,
  codeExpiresAt: Date,
  attempts: { type: Number, default: 0 },
  // Set once the code was entered correctly; needed to create the account.
  tokenHash: String,
  tokenExpiresAt: Date,
  // Used to limit how often codes are sent to this address.
  lastSentAt: Date,
  windowStartedAt: Date,
  sentInWindow: { type: Number, default: 0 },
  // MongoDB deletes the record once this time has passed.
  expiresAt: { type: Date, index: { expireAfterSeconds: 0 } },
});

export default mongoose.model("EmailVerification", emailVerificationSchema);
