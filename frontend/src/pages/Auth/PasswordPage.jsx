import { useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { authApi } from '../../api/authApi';
import { useAuth } from '../../context/AuthContext';
import ThemeToggle from '../../components/ThemeToggle';
import './Auth.css';

const headings = {
  forgot: [
    'Quên mật khẩu?',
    'Nhập email đã đăng ký để nhận liên kết đặt lại mật khẩu.',
  ],
  reset: ['Đặt lại mật khẩu', 'Chọn mật khẩu mới để bảo vệ tài khoản của bạn.'],
  change: [
    'Đổi mật khẩu',
    'Sau khi đổi, bạn cần đăng nhập lại trên các thiết bị.',
  ],
};

export default function PasswordPage({ mode }) {
  const { logout, isAuthenticated } = useAuth();
  const [form, setForm] = useState({
    email: '',
    currentPassword: '',
    newPassword: '',
    confirmation: '',
  });
  const [token, setToken] = useState(
    () => new URLSearchParams(window.location.hash.slice(1)).get('token') || ''
  );
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (mode !== 'reset') return;
    const readLink = () => {
      if (!window.location.hash) return;
      setToken(
        new URLSearchParams(window.location.hash.slice(1)).get('token') || ''
      );
      setMessage('');
      setError('');
      setForm({
        email: '',
        currentPassword: '',
        newPassword: '',
        confirmation: '',
      });
      window.history.replaceState(
        window.history.state,
        '',
        window.location.pathname
      );
    };
    readLink();
    window.addEventListener('hashchange', readLink);
    return () => window.removeEventListener('hashchange', readLink);
  }, [mode]);
  const update = (e) => {
    setForm({ ...form, [e.target.name]: e.target.value });
    setError('');
  };
  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setMessage('');
    if (mode !== 'forgot' && form.newPassword !== form.confirmation) {
      setError('Mật khẩu xác nhận không khớp.');
      return;
    }
    setBusy(true);
    try {
      const response =
        mode === 'forgot'
          ? await authApi.forgotPassword({ email: form.email })
          : mode === 'reset'
            ? await authApi.resetPassword({
                token,
                newPassword: form.newPassword,
              })
            : await authApi.changePassword({
                currentPassword: form.currentPassword,
                newPassword: form.newPassword,
              });
      setMessage(response.data.message);
      setForm({
        email: '',
        currentPassword: '',
        newPassword: '',
        confirmation: '',
      });
      if (mode === 'change') logout();
    } catch (cause) {
      setError(
        cause.response?.data?.message ||
          'Không thể hoàn thành yêu cầu. Vui lòng thử lại.'
      );
    } finally {
      setBusy(false);
    }
  };
  const field = (name, label, autoComplete) => (
    <div className="form-group" key={name}>
      <label htmlFor={name}>{label}</label>
      <input
        id={name}
        name={name}
        type={name === 'email' ? 'email' : visible ? 'text' : 'password'}
        autoComplete={autoComplete}
        value={form[name]}
        onChange={update}
        required
        maxLength={name === 'email' ? 254 : 72}
        disabled={busy}
      />
    </div>
  );
  if (mode === 'change' && !isAuthenticated && !message)
    return <Navigate to="/login" replace />;
  const missingToken = mode === 'reset' && !token;
  return (
    <div className="auth-split-container password-page">
      <aside className="auth-brand-panel">
        <Link to="/" className="brand-header-link">
          <span className="logo-text">SyncDoc</span>
        </Link>
        <div className="brand-hero-text">
          <h1>
            Bảo vệ tài khoản.
            <br />
            Tiếp tục cộng tác.
          </h1>
          <p>Giữ an toàn cho tài liệu và không gian làm việc của bạn.</p>
        </div>
        <p className="brand-footer-quote">SyncDoc · Cộng tác cùng nhau</p>
      </aside>
      <main className="auth-form-panel">
        <div className="auth-theme-control">
          <ThemeToggle />
        </div>
        <div className="auth-form-box">
          <Link
            className="password-back"
            to={mode === 'change' && !message ? '/dashboard' : '/login'}
          >
            ← {mode === 'change' && !message ? 'Về trang chủ' : 'Về đăng nhập'}
          </Link>
          <h1 className="form-title">{headings[mode][0]}</h1>
          <p className="form-subtitle">{headings[mode][1]}</p>
          {error && (
            <div className="auth-alert error" role="alert">
              {error}
            </div>
          )}
          {message && (
            <div className="auth-alert password-success" role="status">
              {message}
            </div>
          )}
          {missingToken ? (
            <div className="auth-alert error" role="alert">
              Liên kết thiếu mã đặt lại mật khẩu.{' '}
              <Link to="/forgot-password">Yêu cầu liên kết mới</Link>
            </div>
          ) : (
            !message && (
              <form onSubmit={submit}>
                {mode === 'forgot' ? (
                  field('email', 'Email đã đăng ký', 'email')
                ) : (
                  <>
                    {mode === 'change' &&
                      field(
                        'currentPassword',
                        'Mật khẩu hiện tại',
                        'current-password'
                      )}
                    {field('newPassword', 'Mật khẩu mới', 'new-password')}
                    {field(
                      'confirmation',
                      'Xác nhận mật khẩu mới',
                      'new-password'
                    )}
                    <p className="password-help">
                      Từ 8–72 ký tự, gồm chữ hoa, chữ thường, số và ký tự đặc
                      biệt (@$!%*?&).
                    </p>
                    <label className="password-visibility">
                      <input
                        type="checkbox"
                        checked={visible}
                        onChange={(e) => setVisible(e.target.checked)}
                      />
                      Hiện mật khẩu
                    </label>
                  </>
                )}
                <button className="submit-btn" type="submit" disabled={busy}>
                  {busy
                    ? 'Đang xử lý...'
                    : mode === 'forgot'
                      ? 'Gửi liên kết đặt lại'
                      : 'Lưu mật khẩu mới'}
                </button>
              </form>
            )
          )}
          {message && (
            <div className="auth-switch-text">
              <Link to="/login">Về đăng nhập</Link>
              {mode === 'forgot' && (
                <button
                  type="button"
                  className="password-link-button"
                  onClick={() => setMessage('')}
                >
                  Gửi lại yêu cầu
                </button>
              )}
            </div>
          )}
          {mode === 'reset' && !message && !missingToken && (
            <div className="auth-switch-text">
              <Link to="/forgot-password">Yêu cầu liên kết mới</Link>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
