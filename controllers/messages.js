import mongoose from "mongoose";
import Message, { conversationOf } from "../models/Message.js";
import User from "../models/User.js";
import { asyncHandler, HttpError } from "../utils/http.js";
import { sendTo } from "../utils/realtime.js";
import { areFriends, SUMMARY_FIELDS, toPublicUser } from "../utils/users.js";
import { messageSchema, validate } from "../utils/validation.js";

const PAGE_SIZE = 30;

/** Everybody the caller has written with, latest first. */
export const getConversations = asyncHandler(async (req, res) => {
  const { id } = req.user;
  const conversations = await Message.aggregate([
    { $match: { $or: [{ from: id }, { to: id }] } },
    { $sort: { _id: -1 } },
    {
      $group: {
        _id: "$conversation",
        lastMessage: { $first: "$$ROOT" },
        unreadCount: {
          $sum: {
            $cond: [
              {
                $and: [
                  { $eq: ["$to", id] },
                  { $eq: [{ $ifNull: ["$readAt", null] }, null] },
                ],
              },
              1,
              0,
            ],
          },
        },
      },
    },
    { $sort: { "lastMessage._id": -1 } },
  ]);

  const otherId = ({ from, to }) => (from === id ? to : from);
  const users = await User.find({
    _id: { $in: conversations.map((item) => otherId(item.lastMessage)) },
  })
    .select(SUMMARY_FIELDS)
    .lean();
  const byId = new Map(users.map((user) => [String(user._id), user]));

  res.json(
    conversations
      .map(({ lastMessage, unreadCount }) => ({
        user: byId.get(otherId(lastMessage)),
        lastMessage,
        unreadCount,
      }))
      .filter(({ user }) => user)
      .map((item) => ({ ...item, user: toPublicUser(item.user) }))
  );
});

/** One page of a conversation, oldest first. `before` is a message id. */
export const getMessages = asyncHandler(async (req, res) => {
  const { before } = req.query;
  const query = { conversation: conversationOf(req.user.id, req.params.userId) };
  if (before !== undefined) {
    if (!mongoose.isObjectIdOrHexString(before)) {
      throw new HttpError(400, "Invalid page");
    }
    query._id = { $lt: before };
  }
  const messages = await Message.find(query)
    .sort({ _id: -1 })
    .limit(PAGE_SIZE + 1)
    .lean();
  res.json({
    messages: messages.slice(0, PAGE_SIZE).reverse(),
    hasMore: messages.length > PAGE_SIZE,
  });
});

export const sendMessage = asyncHandler(async (req, res) => {
  const from = req.user.id;
  const to = req.params.userId;
  const { text } = await validate(messageSchema, req.body);
  if (!(await areFriends(from, to))) {
    throw new HttpError(403, "You can only message your friends");
  }

  const message = await Message.create({
    conversation: conversationOf(from, to),
    from,
    to,
    text,
  });
  // The sender may have the chat open in another window too.
  sendTo(to, "message", message);
  sendTo(from, "message", message);
  res.status(201).json(message);
});

export const markRead = asyncHandler(async (req, res) => {
  const reader = req.user.id;
  const { userId } = req.params;
  const readAt = new Date();
  const { modifiedCount } = await Message.updateMany(
    {
      conversation: conversationOf(reader, userId),
      to: reader,
      readAt: { $exists: false },
    },
    { $set: { readAt } }
  );
  if (modifiedCount > 0) {
    const event = { reader, author: userId, readAt };
    sendTo(userId, "read", event);
    sendTo(reader, "read", event);
  }
  res.status(204).end();
});
