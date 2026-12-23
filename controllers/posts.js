import mongoose from "mongoose";
import Comment from "../models/Comment.js";
import Post from "../models/Post.js";
import User from "../models/User.js";
import { removeUpload, toPicturePath } from "../utils/files.js";
import { asyncHandler, HttpError } from "../utils/http.js";
import { isPremium } from "../utils/users.js";
import { postSchema, validate } from "../utils/validation.js";

const PAGE_SIZE = 10;
// Posts from before scripts/moveComments.js may still hold thousands of them.
const WITHOUT_OLD_COMMENTS = "-comments";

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
    .select(WITHOUT_OLD_COMMENTS)
    .sort({ _id: -1 })
    .limit(PAGE_SIZE + 1)
    .lean();
  return { posts: posts.slice(0, PAGE_SIZE), hasMore: posts.length > PAGE_SIZE };
};

/** Adds the Premium badge of every author. */
const withBadges = async (posts) => {
  const ids = [...new Set(posts.map(({ userId }) => userId))];
  const users = await User.find({ _id: { $in: ids } })
    .select("premiumUntil")
    .lean();
  const byId = new Map(users.map((user) => [String(user._id), user]));
  return posts.map((post) => ({
    ...post,
    isPremium: isPremium(byId.get(post.userId)),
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
  res.json({ ...page, posts: await withBadges(page.posts) });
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
    returnDocument: "after",
  })
    .select(WITHOUT_OLD_COMMENTS)
    .lean();
  if (!updatedPost) throw new HttpError(404, "Post not found");
  const [result] = await withBadges([updatedPost]);
  res.json(result);
});

export const deletePost = asyncHandler(async (req, res) => {
  const post = await Post.findById(req.params.id);
  if (!post) throw new HttpError(404, "Post not found");
  if (post.userId !== req.user.id) {
    throw new HttpError(403, "You can only delete your own posts");
  }

  await post.deleteOne();
  await Comment.deleteMany({ postId: post.id });
  await removeUpload(post.picturePath);
  res.status(204).end();
});
