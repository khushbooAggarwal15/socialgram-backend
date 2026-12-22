import mongoose from "mongoose";

const storySchema = new mongoose.Schema(
  {
    userId: { type: String, required: true, index: true },
    picturePath: { type: String, required: true },
    viewers: { type: [String], default: [] },
    // Expired stories are hidden at once and removed by utils/storyCleanup.js.
    expiresAt: { type: Date, required: true, index: true },
  },
  { timestamps: true }
);

export default mongoose.model("Story", storySchema);
