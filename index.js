import mongoose from "mongoose";
import app from "./app.js";
import env from "./config/env.js";
import Post from "./models/Post.js";
import { startRealtime } from "./utils/realtime.js";
import { startStoryCleanup } from "./utils/storyCleanup.js";

try {
  await mongoose.connect(env.mongoUrl);
} catch (err) {
  console.error(`Could not connect to MongoDB: ${err.message}`);
  process.exit(1);
}

if (await Post.collection.findOne({ "comments.0": { $exists: true } })) {
  console.warn("Older comments are hidden until you run: npm run move-comments");
}

const server = app.listen(env.port, () =>
  console.log(`Server Port: ${env.port}`)
);
startRealtime(server);
startStoryCleanup();
server.on("error", (err) => {
  console.error(`Could not start the server: ${err.message}`);
  process.exit(1);
});
