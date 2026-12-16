// The login JWT lives in localStorage so it survives a page reload. It is sent as `Authorization: Bearer <jwt>`.
const TOKEN_KEY = 'qs_token';

const storage = () => (typeof localStorage === 'undefined' ? null : localStorage);

export const getToken = () => storage()?.getItem(TOKEN_KEY) || null;
export const setToken = (token) => storage()?.setItem(TOKEN_KEY, token);
export const clearToken = () => storage()?.removeItem(TOKEN_KEY);

/** Request interceptor: adds the Bearer header when a token is stored. Works for axios instances and `fetch` headers. */
export const withAuthHeader = (config) => {
  const token = getToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
};
