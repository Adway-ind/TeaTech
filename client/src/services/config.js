// Where the API server lives.
// - Development (`npm run dev`): VITE_API_URL is empty, so requests stay on this site
//   and Vite proxies /api, /uploads and /socket.io to http://localhost:4000.
// - Production build (`npx vite build`): read from client/.env.production.
export const API_ORIGIN = (import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '');

/** Uploaded images are stored as '/uploads/…' - serve them from the API server. */
export function assetUrl(path) {
  if (!path || !API_ORIGIN || typeof path !== 'string') return path;
  return path.startsWith('/uploads/') ? `${API_ORIGIN}${path}` : path;
}
