import Activity from '../models/Activity.js';
import Workspace from '../models/Workspace.js';
import WorkspaceMember from '../models/WorkspaceMember.js';
import { createAppError } from '../utils/controllerError.js';

const validateName = (value) => {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 120)
    throw createAppError('Tên Workspace phải từ 1 đến 120 ký tự', 400);
  return value.trim();
};
export const updateWorkspace = async (workspaceId, userId, name) => {
  const workspace = await Workspace.findOneAndUpdate(
    { _id: workspaceId, ownerId: userId, isDeleted: { $ne: true } },
    { name: validateName(name) },
    { new: true, runValidators: true }
  );
  if (!workspace) throw createAppError('Không tìm thấy Workspace', 404);
  await Activity.create({
    workspaceId,
    userId,
    action: 'RENAMED_WORKSPACE',
    targetId: workspaceId,
  });
  return { ...workspace.toObject(), role: 'owner' };
};
export const deleteWorkspace = async (workspaceId, userId) => {
  const workspace = await Workspace.findOneAndUpdate(
    { _id: workspaceId, ownerId: userId, isDeleted: { $ne: true } },
    { isDeleted: true, deletedAt: new Date() },
    { new: true }
  );
  if (!workspace) throw createAppError('Không tìm thấy Workspace', 404);
  await Activity.create({
    workspaceId,
    userId,
    action: 'DELETED_WORKSPACE',
    targetId: workspaceId,
  });
  return workspace;
};

export const createWorkspace = async (name, userId) => {
  const workspace = await Workspace.create({
    name: validateName(name),
    ownerId: userId,
  });

  await WorkspaceMember.create({
    workspaceId: workspace._id,
    userId,
    role: 'owner',
  });

  await Activity.create({
    workspaceId: workspace._id,
    userId,
    action: 'CREATED_WORKSPACE',
  });

  return workspace;
};

export const getUserWorkspaces = async (userId) => {
  const memberships = await WorkspaceMember.find({
    userId,
    isActive: { $ne: false },
  }).populate({ path: 'workspaceId', match: { isDeleted: { $ne: true } } });

  return memberships
    .filter((membership) => membership.workspaceId)
    .map((membership) => ({
      ...membership.workspaceId.toObject(),
      role: membership.role,
    }));
};

export const getWorkspaceActivities = async (workspaceId) => {
  const activities = await Activity.find({ workspaceId })
    .populate('userId', 'name email')
    .sort({ createdAt: -1 })
    .limit(50);

  return activities.map((activity) => ({
    id: activity._id,
    workspaceId: activity.workspaceId,
    user: activity.userId,
    action: activity.action,
    targetId: activity.targetId,
    // Hoạt động trên tab: tài liệu chứa tab và tên tab lúc thao tác.
    ...(activity.documentId ? { documentId: activity.documentId } : {}),
    ...(activity.targetTitle ? { targetTitle: activity.targetTitle } : {}),
    createdAt: activity.createdAt,
  }));
};
