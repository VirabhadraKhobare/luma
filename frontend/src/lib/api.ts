// VITE_API_URL wins when set (e.g. on Vercel). In a production build with no
// value configured, fall back to the deployed Render backend so auth requests
// never hit the frontend's own domain. In development an empty value uses the
// Vite /api proxy against the local backend.
const apiBaseUrl = (import.meta.env.VITE_API_URL || (import.meta.env.PROD ? 'https://luma-5nfy.onrender.com' : '')).replace(/\/$/, '')

export function apiUrl(path: string): string {
  return `${apiBaseUrl}${path}`
}
