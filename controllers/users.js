import Post from "../models/Post.js";
import User from "../models/User.js";
import { asyncHandler, HttpError } from "../utils/http.js";

const SUMMARY_FIELDS = "firstName lastName occupation location picturePath";
const SEARCH_LIMIT = 8;

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const getUser = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const isOwnProfile = id === req.user.id;

  const user = isOwnProfile
    ? await User.findById(id).lean()
    : await User.findByIdAndUpdate(
        id,
        { $inc: { viewedProfile: 1 } },
        { new: true, timestamps: false }
      )
        .select("-email")
        .lean();

  if (!user) throw new HttpError(404, "User not found");
  const postCount = await Post.countDocuments({ userId: id });
  res.json({ ...user, postCount });
});

export const searchUsers = asyncHandler(async (req, res) => {
  const words = String(req.query.q || "")
    .slice(0, 100)
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return res.json([]);

  // Every word must match, so "jane doe" finds Jane Doe.
  const users = await User.find({
    $and: words.map((word) => {
      const pattern = new RegExp(escapeRegex(word), "i");
      return { $or: [{ firstName: pattern }, { lastName: pattern }] };
    }),
  })
    .select(SUMMARY_FIELDS)
    .limit(SEARCH_LIMIT)
    .lean();
  res.json(users);
});

export const getUserFriends = asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id).select("friends").lean();
  if (!user) throw new HttpError(404, "User not found");

  const friends = await User.find({ _id: { $in: user.friends } })
    .select(SUMMARY_FIELDS)
    .lean();
  res.json(friends);
});

/** Adds or removes a friend for both people, and returns the caller's friend ids. */
export const toggleFriend = asyncHandler(async (req, res) => {
  const { id, friendId } = req.params;
  if (id !== req.user.id) {
    throw new HttpError(403, "You can only change your own friends");
  }
  if (id === friendId) {
    throw new HttpError(400, "You cannot add yourself as a friend");
  }

  const [user, friend] = await Promise.all([
    User.findById(id).select("friends").lean(),
    User.findById(friendId).select("_id").lean(),
  ]);
  if (!user || !friend) throw new HttpError(404, "User not found");

  const operator = user.friends.includes(friendId) ? "$pull" : "$addToSet";
  const [updatedUser] = await Promise.all([
    User.findByIdAndUpdate(
      id,
      { [operator]: { friends: friendId } },
      { new: true }
    ),
    User.updateOne({ _id: friendId }, { [operator]: { friends: id } }),
  ]);
  res.json({ friends: updatedUser.friends });
});
