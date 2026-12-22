import mongoose from "mongoose";

const userSchema = new mongoose.Schema(
  {
    firstName: { type: String, required: true, maxlength: 50 },
    lastName: { type: String, required: true, maxlength: 50 },
    email: { type: String, required: true, maxlength: 254, unique: true },
    // Never returned by queries unless asked for with .select("+password").
    password: { type: String, required: true, select: false },
    // Sessions from before this moment have ended.
    passwordChangedAt: { type: Date, select: false },
    picturePath: { type: String, default: "" },
    premiumUntil: Date,
    friends: { type: [String], default: [] },
    bio: { type: String, default: "", maxlength: 150 },
    // Not asked for at sign-up; shown for accounts that have them.
    location: String,
    occupation: String,
    viewedProfile: { type: Number, default: 0 },
    impressions: { type: Number, default: 0 },
  },
  { timestamps: true }
);

export default mongoose.model("User", userSchema);
