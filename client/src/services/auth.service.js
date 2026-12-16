import axios from 'axios';

import { withAuthHeader } from './token.js';

const api = axios.create({ baseURL: import.meta.env?.VITE_BASE_URL || '' });
api.interceptors.request.use(withAuthHeader);

export const authRegister = (name, email, password, image = '') =>
  api.post('/api/auth/register', { name, email, password, image });

export const authLogin = (email, password) =>
  api.post('/api/auth/login', { email, password });

export const authMe = () =>
  api.get('/api/auth/me');
