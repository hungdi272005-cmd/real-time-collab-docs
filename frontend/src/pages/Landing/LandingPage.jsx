import React from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import ThemeToggle from '../../components/ThemeToggle';
import './Landing.css';

const LandingPage = () => {
  const { isAuthenticated, user } = useAuth();

  return (
    <div className="landing-wrapper">
      {/* 1. Thanh điều hướng (Navbar) */}
      <header className="landing-navbar">
        <div className="nav-container">
          <Link to="/" className="brand-logo">
            <span className="logo-text">SyncDoc</span>
          </Link>

          <nav className="nav-links">
            <a href="#features">Tính năng</a>
            <a href="#how-it-works">Cách hoạt động</a>
          </nav>

          <div className="nav-actions">
            <ThemeToggle />
            {isAuthenticated ? (
              <Link to="/dashboard" className="btn btn-primary">
                Vào Không Gian Làm Việc ({user?.name})
              </Link>
            ) : (
              <>
                <Link to="/login" className="btn btn-outline">
                  Đăng nhập
                </Link>
                <Link to="/register" className="btn btn-primary">
                  Bắt đầu miễn phí
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      {/* 2. Hero Section */}
      <section className="hero-section">
        <div className="hero-content">
          <h1 className="hero-title">
            Tài liệu chung, cập nhật cùng lúc.
          </h1>
          <p className="hero-desc">
            Tạo workspace cho nhóm, lưu tài liệu tập trung và cùng chỉnh sửa
            trong một nơi.
          </p>
          <div className="hero-cta-group">
            <Link
              to={isAuthenticated ? '/dashboard' : '/register'}
              className="btn btn-primary btn-lg"
            >
              {isAuthenticated ? 'Mở workspace' : 'Tạo tài khoản'}
            </Link>
            {!isAuthenticated && (
              <Link to="/login" className="btn btn-secondary btn-lg">
                Đăng nhập tài khoản
              </Link>
            )}
          </div>
        </div>

      </section>

      {/* 3. Tính năng cốt lõi */}
      <section id="features" className="features-section">
        <div className="section-header">
          <h2>Công cụ làm việc</h2>
          <p>Những chức năng chính trong một workspace.</p>
        </div>

        <div className="features-grid">
          <div className="feature-card">
            <h3>Đồng chỉnh sửa</h3>
            <p>
              Thành viên có quyền có thể cùng sửa một tài liệu và thấy thay đổi
              ngay khi chúng được cập nhật.
            </p>
          </div>

          <div className="feature-card">
            <h3>Tài liệu theo workspace</h3>
            <p>
              Tạo và tìm tài liệu trong workspace của từng nhóm, thay vì lưu
              rải rác ở nhiều nơi.
            </p>
          </div>

          <div className="feature-card">
            <h3>Thành viên và quyền</h3>
            <p>
              Quản lý thành viên, quyền truy cập và theo dõi hoạt động trong
              workspace.
            </p>
          </div>
        </div>
      </section>

      {/* 4. Cách hoạt động */}
      <section id="how-it-works" className="steps-section">
        <div className="section-header">
          <h2>Cách hoạt động</h2>
          <p>Chỉ 3 bước đơn giản để bắt đầu làm việc cùng nhóm</p>
        </div>

        <div className="steps-container">
          <div className="step-card">
            <div className="step-number">1</div>
            <h4>Tạo Workspace</h4>
            <p>
              Khởi tạo không gian làm việc riêng cho nhóm hoặc môn học của bạn
              chỉ trong vài giây.
            </p>
          </div>
          <div className="step-card">
            <div className="step-number">2</div>
            <h4>Mời thành viên</h4>
            <p>
              Thêm các bạn cùng nhóm vào Workspace để chia sẻ quyền chỉnh sửa và
              cùng thảo luận.
            </p>
          </div>
          <div className="step-card">
            <div className="step-number">3</div>
            <h4>Cùng tạo & Chỉnh sửa</h4>
            <p>
              Tạo tài liệu mới và bắt đầu gõ cùng nhau trong thời gian thực mượt
              mà.
            </p>
          </div>
        </div>
      </section>

      {/* 5. Footer */}
      <footer className="landing-footer">
        <div className="footer-content">
          <div className="footer-brand">SyncDoc</div>
          <p>
            © 2026 SyncDoc - Đồ án Hệ thống cộng tác chỉnh sửa tài liệu trực
            tuyến theo thời gian thực.
          </p>
        </div>
      </footer>
    </div>
  );
};

export default LandingPage;
