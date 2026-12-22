import FriendRequest from "../models/FriendRequest.js";
import User from "../models/User.js";
import { asyncHandler, HttpError } from "../utils/http.js";
import { sendTo } from "../utils/realtime.js";
import { areFriends, SUMMARY_FIELDS, toPublicUser } from "../utils/users.js";

/** Matches a request between two people, whoever sent it. */
const between = (a, b) => ({
  $or: [
    { from: a, to: b },
    { from: b, to: a },
  ],
});

/** The caller's friends, and the requests that wait for an answer. */
const sendState = async (req, res) => {
  const { id } = req.user;
  const [me, sent, received] = await Promise.all([
    User.findById(id).select("friends").lean(),
    FriendRequest.find({ from: id }).lean(),
    FriendRequest.find({ to: id }).sort({ _id: -1 }).lean(),
  ]);
  if (!me) throw new HttpError(401, "Your account no longer exists");

  const senders = await User.find({ _id: { $in: received.map((r) => r.from) } })
    .select(SUMMARY_FIELDS)
    .lean();
  const byId = new Map(senders.map((user) => [String(user._id), user]));
  res.json({
    friends: me.friends ?? [],
    sent: sent.map((request) => request.to),
    received: received
      .map((request) => byId.get(request.from))
      .filter(Boolean)
      .map(toPublicUser),
  });
};

/** Both people see the change at once, in every open window. */
const announce = (...ids) => ids.forEach((id) => sendTo(id, "friends"));

/** Makes two people friends if `from` asked `to`. Returns whether they did. */
const accept = async (from, to) => {
  const request = await FriendRequest.findOneAndDelete({ from, to });
  if (!request) return false;
  await Promise.all([
    User.updateOne({ _id: from }, { $addToSet: { friends: to } }),
    User.updateOne({ _id: to }, { $addToSet: { friends: from } }),
    FriendRequest.deleteMany(between(from, to)),
  ]);
  return true;
};

export const getFriendState = asyncHandler(sendState);

export const sendRequest = asyncHandler(async (req, res) => {
  const from = req.user.id;
  const to = req.params.id;
  if (from === to) {
    throw new HttpError(400, "You cannot add yourself as a friend");
  }
  if (!(await User.exists({ _id: to }))) {
    throw new HttpError(404, "User not found");
  }

  if (!(await areFriends(from, to))) {
    // If the other person asked first, both want it.
    const isAccepted = await accept(to, from);
    if (!isAccepted) {
      await FriendRequest.updateOne({ from, to }, {}, { upsert: true });
    }
    announce(from, to);
  }
  await sendState(req, res);
});

export const acceptRequest = asyncHandler(async (req, res) => {
  const from = req.params.id;
  const to = req.user.id;
  if (!(await accept(from, to))) {
    throw new HttpError(404, "This friend request is no longer available");
  }
  announce(from, to);
  await sendState(req, res);
});

/** Takes back a request, or declines one. */
export const removeRequest = asyncHandler(async (req, res) => {
  await FriendRequest.deleteMany(between(req.user.id, req.params.id));
  announce(req.user.id, req.params.id);
  await sendState(req, res);
});

export const removeFriend = asyncHandler(async (req, res) => {
  const { id } = req.user;
  const friendId = req.params.id;
  await Promise.all([
    User.updateOne({ _id: id }, { $pull: { friends: friendId } }),
    User.updateOne({ _id: friendId }, { $pull: { friends: id } }),
  ]);
  announce(id, friendId);
  await sendState(req, res);
});
