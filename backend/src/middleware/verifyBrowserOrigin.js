const defaultOrigins = ['http://localhost:5173', 'http://127.0.0.1:5173'];

export const verifyBrowserOrigin = (req, res, next) => {
  const allowed = (process.env.CORS_ORIGINS || defaultOrigins.join(','))
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  if (!req.get('origin') || !allowed.includes(req.get('origin')))
    return res.status(403).json({ message: 'Nguồn yêu cầu không được phép.' });
  return next();
};
