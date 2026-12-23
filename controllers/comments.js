import mongoose from "mongoose";
import Comment from "../models/Comment.js";
import Post from "../models/Post.js";
import User from "../models/User.js";
import { asyncHandler, HttpError } from "../utils/http.js";
import { isPremium } from "../utils/users.js";
import { commentSchema, validate } from "../utils/validation.js";

const PAGE_SIZE = 20;

/** Adds the current name, picture and Premium badge of every author. */
const withAuthors = async (comments) => {
  const ids = comments.map(({ userId }) => userId).filter(Boolean);
  const users = await User.find({ _id: { $in: [...new Set(ids)] } })
    .select("firstName lastName picturePath premiumUntil")
    .lean();
  const byId = new Map(users.map((user) => [String(user._id), user]));

  return comments.map((comment) => {
    const user = byId.get(comment.userId);
    if (!user) return { ...comment, userId: undefined };
    return {
      ...comment,
      name: `${user.firstName} ${user.lastName}`,
      picturePath: user.picturePath,
      isPremium: isPremium(user),
    };
  });
};

/** The latest comments, oldest first. `before` is the id of a comment. */
export const getComments = asyncHandler(async (req, res) => {
  const { before } = req.query;
  const query = { postId: req.params.id };
  if (before !== undefined) {
    if (!mongoose.isObjectIdOrHexString(before)) {
      throw new HttpError(400, "Invalid page");
    }
    query._id = { $lt: before };
  }
  const comments = await Comment.find(query)
    .sort({ _id: -1 })
    .limit(PAGE_SIZE + 1)
    .lean();
  res.json({
    comments: await withAuthors(comments.slice(0, PAGE_SIZE).reverse()),
    hasMore: comments.length > PAGE_SIZE,
  });
});

export const addComment = asyncHandler(async (req, res) => {
  const { text } = await validate(commentSchema, req.body);
  const postId = req.params.id;
  if (!(await Post.exists({ _id: postId }))) {
    throw new HttpError(404, "Post not found");
  }

  const comment = await Comment.create({ postId, userId: req.user.id, text });
  const post = await Post.findByIdAndUpdate(
    postId,
    { $inc: { commentCount: 1 } },
    { returnDocument: "after", timestamps: false }
  ).select("commentCount");
  if (!post) {
    // The post was deleted in the meantime.
    await comment.deleteOne();
    throw new HttpError(404, "Post not found");
  }
  const [result] = await withAuthors([comment.toObject()]);
  res.status(201).json({ comment: result, commentCount: post.commentCount });
});
