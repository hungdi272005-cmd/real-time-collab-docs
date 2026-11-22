import { useEffect, useState } from 'react';
import { workspaceApi } from '../../api/workspaceApi';
import './WorkspaceManagement.css';

const actions = {
  CREATED_WORKSPACE: 'đã tạo workspace',
  RENAMED_WORKSPACE: 'đã đổi tên workspace',
  DELETED_WORKSPACE: 'đã xóa workspace',
  CREATED_DOCUMENT: 'đã tạo tài liệu',
  RENAMED_DOCUMENT: 'đã đổi tên tài liệu',
  DELETED_DOCUMENT: 'đã xóa tài liệu',
  CREATED_TAB: 'đã tạo tab',
  RENAMED_TAB: 'đã đổi tên tab',
  DELETED_TAB: 'đã xóa tab',
  INVITED_MEMBER: 'đã mời thành viên',
  REINVITED_MEMBER: 'đã mời lại thành viên',
  UPDATED_MEMBER_ROLE: 'đã thay đổi vai trò thành viên',
  REMOVED_MEMBER: 'đã xóa thành viên khỏi workspace',
};
export default function WorkspaceActivities({ workspaceId }) {
  const [activities, setActivities] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let current = true;
    const controller = new AbortController();
    setLoading(true);
    setError('');
    workspaceApi
      .getActivities(workspaceId, { signal: controller.signal })
      .then(({ data }) => {
        if (current) setActivities(data.activities || []);
      })
      .catch((err) => {
        if (current)
          setError(err.response?.data?.message || 'Không thể tải hoạt động.');
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
      controller.abort();
    };
  }, [workspaceId, reload]);
  return (
    <section className="wm-section">
      <div className="wm-heading">
        <div>
          <h2>Hoạt động</h2>
          <p>Tối đa 50 hoạt động gần nhất của workspace.</p>
        </div>
        <button
          className="wm-button"
          disabled={loading}
          onClick={() => setReload((value) => value + 1)}
        >
          Làm mới
        </button>
      </div>
      {loading ? (
        <p role="status">Đang tải hoạt động...</p>
      ) : error ? (
        <p role="alert" className="wm-error">
          {error}
        </p>
      ) : activities.length === 0 ? (
        <p>Chưa có hoạt động nào.</p>
      ) : (
        <ol className="wm-list">
          {activities.map((activity) => (
            <li className="wm-row" key={activity.id}>
              <div className="wm-person">
                <span>
                  <strong>
                    {activity.user?.name ||
                      activity.user?.email ||
                      'Người dùng không còn tồn tại'}
                  </strong>{' '}
                  {actions[activity.action] || activity.action}
                  {activity.targetTitle && <> “{activity.targetTitle}”</>}
                </span>
                {activity.documentId ? (
                  <small>
                    ID tài liệu: {activity.documentId} · ID tab:{' '}
                    {activity.targetId}
                  </small>
                ) : (
                  activity.targetId && (
                    <small>ID đối tượng: {activity.targetId}</small>
                  )
                )}
              </div>
              <time dateTime={activity.createdAt}>
                {new Date(activity.createdAt).toLocaleString('vi-VN')}
              </time>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
