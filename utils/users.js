import User from "../models/User.js";

export const SUMMARY_FIELDS =
  "firstName lastName occupation location picturePath premiumUntil";

export const isPremium = (user) => user?.premiumUntil > new Date();

/** What other people may see: a badge, but not when the plan ends. */
export const toPublicUser = ({ premiumUntil, email, password, ...user }) => ({
  ...user,
  isPremium: isPremium({ premiumUntil }),
});

/** What the user may see about themselves. */
export const toOwnUser = ({ password, ...user }) => ({
  ...user,
  isPremium: isPremium(user),
});

export const areFriends = (userId, otherId) =>
  User.exists({ _id: userId, friends: otherId });
