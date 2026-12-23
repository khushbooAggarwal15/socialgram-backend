import mongoose from "mongoose";

const commentSchema = new mongoose.Schema(
  {
    postId: { type: String, required: true },
    // Sample comments and very old ones have no author.
    userId: String,
    text: { type: String, required: true, maxlength: 500 },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);
commentSchema.index({ postId: 1, _id: -1 });

export default mongoose.model("Comment", commentSchema);
