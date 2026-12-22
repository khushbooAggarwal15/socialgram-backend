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
  assetsDir,
  uploadsDir: path.join(assetsDir, "uploads"),
};

export default env;
