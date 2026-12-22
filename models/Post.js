import mongoose from "mongoose";

const postSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true, index: true },
    firstName: { type: String, required: true },
    lastName: { type: String, required: true },
    location: String,
    description: String,
    picturePath: String,
    userPicturePath: String,
    likes: { type: Map, of: Boolean, default: {} },
    // Items are { userId, name, text, createdAt }; older ones are plain strings.
    comments: { type: Array, default: [] },
  },
  { timestamps: true }
);

export default mongoose.model("Post", postSchema);
