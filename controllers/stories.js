import path from "path";
import Story from "../models/Story.js";
import User from "../models/User.js";
import { removeUpload, toDiskPath, toPicturePath } from "../utils/files.js";
import { asyncHandler, HttpError } from "../utils/http.js";
import { isPictureLinkValid, toPictureUrl } from "../utils/storyPicture.js";
import { areFriends, SUMMARY_FIELDS, toPublicUser } from "../utils/users.js";

const DAY = 24 * 60 * 60 * 1000;

const present = ({ viewers, picturePath, ...story }, viewerId) => {
  const isOwn = story.userId === viewerId;
  return {
    ...story,
    pictureUrl: toPictureUrl(story._id),
    isSeen: isOwn || viewers.includes(viewerId),
    // Only the author learns how many people looked.
    ...(isOwn && { viewCount: viewers.length }),
  };
};

/** Active stories of the caller and their friends, grouped by person. */
export const getStories = asyncHandler(async (req, res) => {
  const { id } = req.user;
  const me = await User.findById(id).select("friends").lean();
  if (!me) throw new HttpError(401, "Your account no longer exists");

  const stories = await Story.find({
    userId: { $in: [id, ...(me.friends ?? [])] },
    expiresAt: { $gt: new Date() },
  })
    .sort({ _id: 1 })
    .lean();
  const users = await User.find({
    _id: { $in: [...new Set(stories.map((story) => story.userId))] },
  })
    .select(SUMMARY_FIELDS)
    .lean();

  const groups = users.map((user) => ({
    user: toPublicUser(user),
    stories: stories
      .filter((story) => story.userId === String(user._id))
      .map((story) => present(story, id)),
  }));
  // The caller first, then unseen stories, then the latest.
  const rank = ({ user, stories: items }) => [
    Number(String(user._id) === id),
    Number(items.some((story) => !story.isSeen)),
    +items.at(-1).createdAt,
  ];
  groups.sort((a, b) => {
    const [x, y] = [rank(a), rank(b)];
    const index = x.findIndex((value, i) => value !== y[i]);
    return index === -1 ? 0 : y[index] - x[index];
  });
  res.json(groups);
});

export const createStory = asyncHandler(async (req, res) => {
  if (!req.file) throw new HttpError(400, "Please choose a photo");
  const story = await Story.create({
    userId: req.user.id,
    picturePath: toPicturePath(req.file),
    expiresAt: Date.now() + DAY,
  });
  res.status(201).json(present(story.toObject(), req.user.id));
});

const findActive = async (id) => {
  const story = await Story.findOne({
    _id: id,
    expiresAt: { $gt: new Date() },
  }).lean();
  if (!story) throw new HttpError(404, "This story is no longer available");
  return story;
};

export const getStoryPicture = asyncHandler(async (req, res, next) => {
  const { id } = req.params;
  if (!isPictureLinkValid(id, req.query)) {
    throw new HttpError(403, "This link has expired");
  }
  const { picturePath } = await findActive(id);
  const file = toDiskPath(picturePath);
  if (!file) throw new HttpError(404, "Picture not found");
  res.set("Cache-Control", "private, max-age=3600");
  const options = { root: path.dirname(file), cacheControl: false };
  res.sendFile(path.basename(file), options, (err) => {
    if (!err) return;
    if (res.headersSent) res.destroy();
    else next(new HttpError(404, "Picture not found"));
  });
});

export const viewStory = asyncHandler(async (req, res) => {
  const story = await findActive(req.params.id);
  if (story.userId !== req.user.id) {
    if (!(await areFriends(req.user.id, story.userId))) {
      throw new HttpError(403, "Only friends can see this story");
    }
    await Story.updateOne(
      { _id: story._id },
      { $addToSet: { viewers: req.user.id } }
    );
  }
  res.status(204).end();
});

const findOwn = async (req) => {
  const story = await findActive(req.params.id);
  if (story.userId !== req.user.id) {
    throw new HttpError(403, "This is not your story");
  }
  return story;
};

export const getStoryViewers = asyncHandler(async (req, res) => {
  const { viewers } = await findOwn(req);
  const users = await User.find({ _id: { $in: viewers } })
    .select(SUMMARY_FIELDS)
    .lean();
  res.json(users.map(toPublicUser));
});

export const deleteStory = asyncHandler(async (req, res) => {
  const story = await findOwn(req);
  await Story.deleteOne({ _id: story._id });
  await removeUpload(story.picturePath);
  res.status(204).end();
});
