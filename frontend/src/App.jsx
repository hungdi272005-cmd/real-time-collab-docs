import React, { lazy, Suspense } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import LandingPage from './pages/Landing/LandingPage';
import LoginPage from './pages/Auth/LoginPage';
import RegisterPage from './pages/Auth/RegisterPage';
import PasswordPage from './pages/Auth/PasswordPage';
import DashboardPage from './pages/Dashboard/DashboardPage';
import WorkspacePage from './pages/Dashboard/WorkspacePage';
import { useAuth } from './context/AuthContext';
const EditorPoc = lazy(() => import('./pages/Editor/EditorPoc'));
const CollaborativeEditor = lazy(
  () => import('./pages/Editor/CollaborativeEditor')
);

// ProtectedRoute: Chỉ cho phép truy cập nếu đã đăng nhập
const ProtectedRoute = ({ children }) => {
  const { isAuthenticated } = useAuth();
  const location = useLocation();
  return isAuthenticated ? (
    children
  ) : (
    <Navigate
      to="/login"
      replace
      state={{ from: `${location.pathname}${location.search}${location.hash}` }}
    />
  );
};

function App() {
  return (
    <Suspense fallback={<p role="status">Đang tải trang...</p>}>
      <Routes>
        {/* Trang chủ Landing Page giới thiệu sản phẩm */}
        <Route path="/" element={<LandingPage />} />

        {/* Trang Đăng nhập & Đăng ký */}
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route
          path="/forgot-password"
          element={<PasswordPage key="forgot" mode="forgot" />}
        />
        <Route
          path="/reset-password"
          element={<PasswordPage key="reset" mode="reset" />}
        />
        <Route
          path="/account/password"
          element={<PasswordPage key="change" mode="change" />}
        />

        {/* Trang quản lý Workspace (Bảo vệ: phải có tài khoản mới vào được) */}
        <Route
          path="/dashboard"
          element={
            <ProtectedRoute>
              <DashboardPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/workspaces/:workspaceId"
          element={
            <ProtectedRoute>
              <WorkspacePage />
            </ProtectedRoute>
          }
        />

        <Route path="/editor-poc" element={<EditorPoc />} />
        <Route
          path="/workspaces/:workspaceId/documents/:documentId/editor"
          element={
            <ProtectedRoute>
              <CollaborativeEditor />
            </ProtectedRoute>
          }
        />

        {/* Mọi route không tồn tại đều chuyển về trang chủ */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}

export default App;
