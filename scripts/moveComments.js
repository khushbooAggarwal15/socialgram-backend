/*
 * Moves comments that are stored inside posts to their own collection.
 * Needed once for older databases; it is safe to run again.
 * Run: npm run move-comments
 */
import crypto from "crypto";
import mongoose from "mongoose";
import env from "../config/env.js";
import Comment from "../models/Comment.js";
import Post from "../models/Post.js";

/**
 * Always the same id for the same comment, so running this again after an
 * interruption makes no duplicates. Ids also decide the order: they start with
 * the time and end with the position.
 */
const toId = (postId, seconds, index) => {
  const time = seconds.toString(16).padStart(8, "0");
  const post = crypto.createHash("sha256").update(postId).digest("hex").slice(0, 10);
  return new mongoose.Types.ObjectId(
    `${time}${post}${index.toString(16).padStart(6, "0")}`
  );
};

export const moveComments = async () => {
  let moved = 0;
  // The Post model does not know the old field, so this uses the driver.
  const posts = Post.collection.find({ "comments.0": { $exists: true } });
  for await (const { _id, comments, createdAt } of posts) {
    const postId = String(_id);
    let seconds = Math.floor(+(createdAt ?? _id.getTimestamp()) / 1000);
    const operations = comments.map((item, index) => {
      const { userId, text, createdAt: date } =
        typeof item === "string" ? { text: item } : item;
      if (date) seconds = Math.max(seconds, Math.floor(+new Date(date) / 1000));
      return {
        updateOne: {
          filter: { _id: toId(postId, seconds, index) },
          update: {
            $setOnInsert: {
              postId,
              text,
              ...(userId && { userId }),
              ...(date && { createdAt: new Date(date) }),
            },
          },
          upsert: true,
        },
      };
    });
    await Comment.collection.bulkWrite(operations);
    const commentCount = await Comment.countDocuments({ postId });
    // Matching on the old comments leaves out a post that changed meanwhile.
    await Post.collection.updateOne(
      { _id, comments: { $size: comments.length } },
      { $set: { commentCount }, $unset: { comments: 1 } }
    );
    moved += comments.length;
  }
  return moved;
};

if (process.argv[1] === import.meta.filename) {
  await mongoose.connect(env.mongoUrl);
  console.log(`Moved ${await moveComments()} comments.`);
  await mongoose.disconnect();
}
