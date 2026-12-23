import path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";

const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// Resolved from this file, so the server can be started from any folder.
dotenv.config({ path: path.join(serverRoot, ".env") });

const missing = ["MONGO_URL", "JWT_SECRET"].filter((key) => !process.env[key]);
if (missing.length > 0) {
  throw new Error(
    `Missing environment variables: ${missing.join(", ")}. See .env.example.`
  );
}

// Without these, codes are printed in the terminal instead of being emailed.
const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM } = process.env;
const smtp =
  SMTP_HOST && SMTP_USER && SMTP_PASS
    ? {
        host: SMTP_HOST,
        port: Number(SMTP_PORT) || 587,
        user: SMTP_USER,
        pass: SMTP_PASS,
        // MAIL_FROM may be a full address, or only the name to show.
        from: MAIL_FROM?.includes("@")
          ? MAIL_FROM
          : { name: MAIL_FROM || "Socialgram", address: SMTP_USER },
      }
    : null;

const { RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET } = process.env;
const razorpay =
  RAZORPAY_KEY_ID && RAZORPAY_KEY_SECRET
    ? { keyId: RAZORPAY_KEY_ID, keySecret: RAZORPAY_KEY_SECRET }
    : null;

// How many proxies are in front of the server; needed to know real addresses.
const trustProxy = Number(process.env.TRUST_PROXY) || 0;

const assetsDir = path.join(serverRoot, "public", "assets");

const env = {
  port: Number(process.env.PORT) || 3001,
  mongoUrl: process.env.MONGO_URL,
  jwtSecret: process.env.JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || "7d",
  clientUrls: (process.env.CLIENT_URL || "http://localhost:3000")
    .split(",")
    .map((url) => url.trim()),
  maxUploadBytes: (Number(process.env.MAX_UPLOAD_MB) || 5) * 1024 * 1024,
  trustProxy,
  smtp,
  razorpay,
  // While this is off, the website shows Premium as "Coming soon".
  paymentsEnabled: process.env.PAYMENTS_ENABLED === "true",
  paymentsTestMode: process.env.PAYMENTS_TEST_MODE === "true",
  premium: {
    price: Number(process.env.PREMIUM_PRICE) || 199,
    currency: process.env.PREMIUM_CURRENCY || "INR",
    days: Number(process.env.PREMIUM_DAYS) || 30,
  },
  assetsDir,
  uploadsDir: path.join(assetsDir, "uploads"),
  // Outside "public": these pictures are only for friends.
  storiesDir: path.join(serverRoot, "private", "stories"),
};

export default env;
