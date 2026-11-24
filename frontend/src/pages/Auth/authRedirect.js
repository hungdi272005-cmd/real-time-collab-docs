const APP_FALLBACK = '/dashboard';

export const safeReturnTo = (candidate) => {
  const value =
    typeof candidate === 'string'
      ? candidate
      : candidate && typeof candidate.pathname === 'string'
        ? `${candidate.pathname}${candidate.search || ''}${candidate.hash || ''}`
        : '';
  if (!value.startsWith('/') || value.startsWith('//') || value.includes('\\'))
    return APP_FALLBACK;

  try {
    const target = new URL(value, window.location.origin);
    if (
      target.origin !== window.location.origin ||
      ['/login', '/register'].includes(target.pathname)
    )
      return APP_FALLBACK;
    return `${target.pathname}${target.search}${target.hash}`;
  } catch {
    return APP_FALLBACK;
  }
};
