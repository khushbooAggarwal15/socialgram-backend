import cors from "cors";
import express from "express";
import helmet from "helmet";
import morgan from "morgan";
import env from "./config/env.js";
import { errorHandler, notFound } from "./middleware/errors.js";
import authRoutes from "./routes/auth.js";
import messageRoutes from "./routes/messages.js";
import postRoutes from "./routes/posts.js";
import premiumRoutes from "./routes/premium.js";
import storyRoutes from "./routes/stories.js";
import userRoutes from "./routes/users.js";

const app = express();
app.set("trust proxy", env.trustProxy);

// The client runs on another origin and has to be able to load images.
app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
app.use(cors({ origin: env.clientUrls }));
if (process.env.NODE_ENV !== "test") app.use(morgan("dev"));
app.use(express.json());

app.use("/assets", express.static(env.assetsDir));
app.use("/auth", authRoutes);
app.use("/users", userRoutes);
app.use("/posts", postRoutes);
app.use("/stories", storyRoutes);
app.use("/messages", messageRoutes);
app.use("/premium", premiumRoutes);

app.use(notFound);
app.use(errorHandler);

export default app;
