import mongoose from 'mongoose';
import User from '../models/User.js';

export const sessionMatches = (user, version = 0) =>
  !!user &&
  Number.isSafeInteger(version) &&
  version >= 0 &&
  (user.sessionVersion ?? 0) === version;

export const readSessionUser = async (userId) => {
  if (typeof userId !== 'string' || !mongoose.isValidObjectId(userId))
    return null;
  return User.findById(userId)
    .select('sessionVersion')
    .setOptions({ maxTimeMS: 2000, bufferCommands: false })
    .lean();
};

export const isSessionActive = async (userId, version = 0) =>
  sessionMatches(await readSessionUser(userId), version);
