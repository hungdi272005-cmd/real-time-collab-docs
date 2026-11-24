import mongoose from 'mongoose';

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    email: { type: String, required: true, unique: true },
    passwordHash: { type: String },
    googleSub: { type: String, unique: true, sparse: true },
    sessionVersion: { type: Number, default: 0 },
    passwordResetHash: { type: String, select: false },
    passwordResetExpiresAt: { type: Date, select: false },
    passwordResetRequestedAt: { type: Date, select: false },
  },
  { timestamps: true }
);

export default mongoose.model('User', userSchema);
