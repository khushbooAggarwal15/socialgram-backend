import mongoose from "mongoose";

/** One request for a code. An email address may have several at a time. */
const emailVerificationSchema = new mongoose.Schema({
  // Known only to whoever asked, so that others cannot use up the attempts.
  requestId: { type: String, required: true, unique: true },
  email: { type: String, required: true, index: true },
  purpose: { type: String, enum: ["signup", "reset"], required: true },
  client: { type: String, required: true }, // a hash of the IP address
  // The same for simultaneous requests, so that only one of them is saved.
  slot: { type: String, required: true, unique: true },
  // Only hashes are stored, so a database leak does not reveal live codes.
  // Without a code when the email only explained that none is needed.
  codeHash: String,
  codeExpiresAt: Date,
  attempts: { type: Number, default: 0 },
  // Set once the code was entered correctly.
  tokenHash: { type: String, index: true },
  tokenExpiresAt: Date,
  createdAt: { type: Date, required: true },
  // MongoDB deletes the record once this time has passed.
  expiresAt: { type: Date, index: { expireAfterSeconds: 0 } },
});

// A new collection: the old one allowed only one record for each email.
export default mongoose.model(
  "EmailVerification",
  emailVerificationSchema,
  "verificationrequests"
);
