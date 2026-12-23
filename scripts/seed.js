/* Adds the sample users and posts from data/index.js. Run: npm run seed */
import bcrypt from "bcrypt";
import mongoose from "mongoose";
import env from "../config/env.js";
import { posts, users } from "../data/index.js";
import Comment from "../models/Comment.js";
import Post from "../models/Post.js";
import User from "../models/User.js";

const password = process.env.SEED_PASSWORD;
if (!password) {
  console.error("Set SEED_PASSWORD in .env first.");
  process.exit(1);
}

await mongoose.connect(env.mongoUrl);
if (await User.exists({ email: { $in: users.map((user) => user.email) } })) {
  console.log("Sample data is already there. Nothing was changed.");
} else {
  const hash = await bcrypt.hash(password, 10);
  await User.insertMany(users.map((user) => ({ ...user, password: hash })));
  await Post.insertMany(
    posts.map(({ comments, ...post }) => ({
      ...post,
      commentCount: comments.length,
    }))
  );
  await Comment.insertMany(
    posts.flatMap(({ _id, comments }) =>
      comments.map((text) => ({ postId: String(_id), text }))
    )
  );
  console.log(`Added ${users.length} users and ${posts.length} posts.`);
}
await mongoose.disconnect();
