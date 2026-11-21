export const resolveYjsUrl = ({
  apiUrl = 'http://localhost:5000/api',
  yjsUrl,
  pageUrl = 'http://localhost:5173',
} = {}) => {
  if (yjsUrl) return yjsUrl.replace(/\/+$/, '');
  const url = new URL(apiUrl || 'http://localhost:5000/api', pageUrl);
  if (!['http:', 'https:'].includes(url.protocol))
    throw new Error('API URL must use HTTP or HTTPS');
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.pathname = '/yjs';
  url.search = '';
  url.hash = '';
  return url.href;
};
