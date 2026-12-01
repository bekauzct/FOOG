// Thin fetch wrapper. NEXT_PUBLIC_API_URL is empty when the API is served from the
// same origin (behind the bundled nginx), or e.g. http://localhost:4000 in development.
// NEXT_PUBLIC_BASE_PATH (masalan "/quizpro"): ilova ichki yo‘lda ishlaydi, API va Socket.IO ham shu yo‘l ostida.
export const BASE_PATH = (process.env.NEXT_PUBLIC_BASE_PATH || '').replace(/\/$/, '');
export const API_URL = (process.env.NEXT_PUBLIC_API_URL || BASE_PATH).replace(/\/$/, '');
export const SOCKET_URL = (process.env.NEXT_PUBLIC_API_URL || '').replace(/\/$/, '') || (typeof window !== 'undefined' ? window.location.origin : '');
export const SOCKET_PATH = `${process.env.NEXT_PUBLIC_API_URL ? '' : BASE_PATH}/socket.io`;
/** Brauzerdagi yo‘l, basePath’siz (router.push / ?next= uchun) */
export const appPath = () => (typeof window === 'undefined' ? '/' : (window.location.pathname.slice(BASE_PATH.length) || '/'));

const TOKEN_KEY = 'qp_token';

export const getToken = () => (typeof window === 'undefined' ? null : localStorage.getItem(TOKEN_KEY));
export const setToken = (t) => (t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY));

export class ApiError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export async function api(path, { method = 'GET', body, form, signal } = {}) {
  const headers = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  let res;
  try {
    res = await fetch(`${API_URL}/api${path}`, {
      method,
      headers,
      signal,
      body: form ?? (body !== undefined ? JSON.stringify(body) : undefined),
    });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new ApiError(0, 'Serverga ulanib boʻlmadi. Internetni tekshiring.');
  }

  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && token) {
      setToken(null);
      if (typeof window !== 'undefined' && !appPath().startsWith('/login')) {
        location.href = `${BASE_PATH}/login?next=${encodeURIComponent(appPath())}`;
      }
    }
    const detail = data.details?.[0]?.message;
    throw new ApiError(res.status, detail ? `${data.error}: ${detail}` : data.error || 'Xatolik yuz berdi', data.details);
  }
  return data;
}

/** Downloads an authenticated file (PDF/Excel export). */
export async function download(path, filename) {
  const res = await fetch(`${API_URL}/api${path}`, { headers: { Authorization: `Bearer ${getToken()}` } });
  if (!res.ok) throw new ApiError(res.status, 'Faylni yuklab boʻlmadi');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
