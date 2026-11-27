import axios from 'axios';
import { getSessionId, getToken, setToken } from '../utils/session.js';
import { API_ORIGIN } from './config.js';

export const api = axios.create({ baseURL: `${API_ORIGIN}/api`, timeout: 15000 });

api.interceptors.request.use((config) => {
  config.headers['X-Customer-Session'] = getSessionId();
  const token = getToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (res) => res,
  (err) => {
    // Expired / revoked staff login - tell AuthContext to log out.
    if (err.response?.status === 401 && getToken() && !err.config?.url?.includes('/auth/login')) {
      setToken(null);
      window.dispatchEvent(new Event('teatech:logout'));
    }
    return Promise.reject(err);
  },
);

export function errorMessage(err, fallback = 'Something went wrong. Please try again.') {
  if (err?.response?.data?.error) return err.response.data.error;
  if (err?.code === 'ECONNABORTED') return 'The request timed out. Please check your connection.';
  if (err?.request && !err.response) return 'Cannot reach the café server. Please check your connection.';
  return fallback;
}

/** Downloads a bill PDF (needs our headers, so a plain link will not do). */
export async function downloadFile(url, filename) {
  const res = await api.get(url, { responseType: 'blob' });
  const href = URL.createObjectURL(res.data);
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 10000);
}

export async function uploadImage(file) {
  const form = new FormData();
  form.append('image', file);
  const { data } = await api.post('/uploads', form);
  return data.url;
}
