import React, {
  createContext,
  useState,
  useContext,
  useEffect,
  useCallback,
} from 'react';

const AuthContext = createContext();

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(() => {
    const savedUser = localStorage.getItem('user');
    return savedUser ? JSON.parse(savedUser) : null;
  });
  const [token, setToken] = useState(
    () => localStorage.getItem('token') || null
  );

  const login = (userData, userToken) => {
    setUser(userData);
    setToken(userToken);
    localStorage.setItem('user', JSON.stringify(userData));
    localStorage.setItem('token', userToken);
  };

  const logout = useCallback(() => {
    setUser(null);
    setToken(null);
    localStorage.removeItem('user');
    localStorage.removeItem('token');
  }, []);

  useEffect(() => {
    const sync = (event) => {
      if (event.key === 'token' || event.key === null) {
        setToken(localStorage.getItem('token'));
        try {
          setUser(JSON.parse(localStorage.getItem('user') || 'null'));
        } catch {
          setUser(null);
        }
      }
    };
    window.addEventListener('storage', sync);
    window.addEventListener('auth:expired', logout);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener('auth:expired', logout);
    };
  }, [logout]);

  return (
    <AuthContext.Provider
      value={{ user, token, login, logout, isAuthenticated: !!token }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
