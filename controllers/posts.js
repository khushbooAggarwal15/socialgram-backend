import mongoose from "mongoose";
import Post from "../models/Post.js";
import User from "../models/User.js";
import { removeUpload, toPicturePath } from "../utils/files.js";
import { asyncHandler, HttpError } from "../utils/http.js";
import { isPremium } from "../utils/users.js";
import { commentSchema, postSchema, validate } from "../utils/validation.js";

const PAGE_SIZE = 10;

/** Returns one page, newest first. `before` is the id of the last post seen. */
const findPage = async (filter, before) => {
  const query = { ...filter };
  if (before !== undefined) {
    if (!mongoose.isObjectIdOrHexString(before)) {
      throw new HttpError(400, "Invalid page");
    }
    query._id = { $lt: before };
  }

  // One extra post tells us whether there is another page.
  const posts = await Post.find(query)
    .sort({ _id: -1 })
    .limit(PAGE_SIZE + 1)
    .lean();
  return { posts: posts.slice(0, PAGE_SIZE), hasMore: posts.length > PAGE_SIZE };
};

/** Adds the current picture and Premium badge of everybody shown in a post. */
const withPeople = async (posts) => {
  // Older comments are plain strings without a user.
  const ids = posts.flatMap((post) => [
    post.userId,
    ...post.comments.map((comment) => comment.userId).filter(Boolean),
  ]);
  const users = await User.find({ _id: { $in: [...new Set(ids)] } })
    .select("picturePath premiumUntil")
    .lean();
  const byId = new Map(users.map((user) => [String(user._id), user]));

  return posts.map((post) => ({
    ...post,
    isPremium: isPremium(byId.get(post.userId)),
    comments: post.comments.map((comment) =>
      comment.userId
        ? {
            ...comment,
            picturePath: byId.get(comment.userId)?.picturePath,
            isPremium: isPremium(byId.get(comment.userId)),
          }
        : comment
    ),
  }));
};

/** Counts each post shown to somebody other than its author. */
const recordImpressions = async (posts, viewerId) => {
  const counts = {};
  for (const { userId } of posts) {
    if (userId !== viewerId) counts[userId] = (counts[userId] || 0) + 1;
  }
  const updates = Object.entries(counts).map(([userId, count]) => ({
    updateOne: {
      filter: { _id: userId },
      update: { $inc: { impressions: count } },
      timestamps: false,
    },
  }));
  if (updates.length > 0) await User.bulkWrite(updates);
};

const sendPage = async (req, res, filter) => {
  const page = await findPage(filter, req.query.before);
  await recordImpressions(page.posts, req.user.id);
  res.json({ ...page, posts: await withPeople(page.posts) });
};

/** The caller's own posts and those of their friends. */
export const getFeedPosts = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user.id).select("friends").lean();
  if (!user) throw new HttpError(401, "Your account no longer exists");
  await sendPage(req, res, {
    userId: { $in: [req.user.id, ...(user.friends ?? [])] },
  });
});

/** Everybody else's posts. */
export const getExplorePosts = asyncHandler((req, res) =>
  sendPage(req, res, { userId: { $ne: req.user.id } })
);

export const getUserPosts = asyncHandler((req, res) =>
  sendPage(req, res, { userId: req.params.userId })
);

export const createPost = asyncHandler(async (req, res) => {
  const { description } = await validate(postSchema, req.body);
  if (!description && !req.file) {
    throw new HttpError(400, "Write something or add an image");
  }

  const user = await User.findById(req.user.id).lean();
  if (!user) throw new HttpError(401, "Your account no longer exists");

  const post = await Post.create({
    userId: req.user.id,
    firstName: user.firstName,
    lastName: user.lastName,
    location: user.location,
    userPicturePath: user.picturePath,
    description,
    picturePath: toPicturePath(req.file),
  });
  res.status(201).json({
    ...post.toObject({ flattenMaps: true }),
    isPremium: isPremium(user),
  });
});

export const likePost = asyncHandler(async (req, res) => {
  const post = await Post.findById(req.params.id).select("likes");
  if (!post) throw new HttpError(404, "Post not found");

  const field = `likes.${req.user.id}`;
  const update = post.likes?.get(req.user.id)
    ? { $unset: { [field]: 1 } }
    : { $set: { [field]: true } };
  const updatedPost = await Post.findByIdAndUpdate(post.id, update, {
    new: true,
  }).lean();
  if (!updatedPost) throw new HttpError(404, "Post not found");
  const [result] = await withPeople([updatedPost]);
  res.json(result);
});

export const addComment = asyncHandler(async (req, res) => {
  const { text } = await validate(commentSchema, req.body);
  const user = await User.findById(req.user.id).lean();
  if (!user) throw new HttpError(401, "Your account no longer exists");

  const comment = {
    userId: req.user.id,
    name: `${user.firstName} ${user.lastName}`,
    text,
    createdAt: new Date(),
  };
  const post = await Post.findByIdAndUpdate(
    req.params.id,
    { $push: { comments: comment } },
    { new: true }
  ).lean();
  if (!post) throw new HttpError(404, "Post not found");
  const [result] = await withPeople([post]);
  res.status(201).json(result);
});

export const deletePost = asyncHandler(async (req, res) => {
  const post = await Post.findById(req.params.id);
  if (!post) throw new HttpError(404, "Post not found");
  if (post.userId !== req.user.id) {
    throw new HttpError(403, "You can only delete your own posts");
  }

  await post.deleteOne();
  await removeUpload(post.picturePath);
  res.status(204).end();
});
