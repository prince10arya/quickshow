import axios from 'axios';

// Login state is a server-side session. The server sets an httpOnly cookie that JavaScript cannot read,
// so there is no token to store in the client. `withCredentials` makes the browser send the cookie.
const api = axios.create({ baseURL: import.meta.env?.VITE_BASE_URL || '', withCredentials: true });

export const authRegister = (name, email, password, image = '') =>
  api.post('/api/auth/register', { name, email, password, image });

export const authLogin = (email, password) =>
  api.post('/api/auth/login', { email, password });

export const authLogout = () =>
  api.post('/api/auth/logout');

export const authMe = () =>
  api.get('/api/auth/me');
