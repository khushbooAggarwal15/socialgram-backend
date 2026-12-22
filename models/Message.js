import mongoose from "mongoose";

const messageSchema = new mongoose.Schema(
  {
    // The same for both people, so one query finds the whole conversation.
    conversation: { type: String, required: true },
    from: { type: String, required: true, index: true },
    to: { type: String, required: true, index: true },
    text: { type: String, required: true, maxlength: 1000 },
    readAt: Date,
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);
messageSchema.index({ conversation: 1, _id: -1 });

export const conversationOf = (a, b) => [a, b].sort().join(":");

export default mongoose.model("Message", messageSchema);
