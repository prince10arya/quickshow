import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import axios from 'axios';
import { authLogin, authMe, authRegister } from '../../services/auth.service.js';
import { clearToken, getToken, setToken } from '../../services/token.js';

// On every page load the stored token is sent to /me; the server answers with the user or 401.
export const bootstrapAuth = createAsyncThunk('auth/bootstrap', async (_, { rejectWithValue }) => {
  if (!getToken()) return rejectWithValue('Not signed in');
  try {
    const { data } = await authMe();
    return data.user;
  } catch (err) {
    // Expired, forged or revoked-by-deletion tokens are useless; drop them so we stop sending them.
    if (err.response?.status === 401) clearToken();
    return rejectWithValue(err.response?.data?.message || err.message);
  }
});

export const loginUser = createAsyncThunk('auth/login', async ({ email, password }, { rejectWithValue }) => {
  try {
    const { data } = await authLogin(email, password);
    setToken(data.token);
    return data.user;
  } catch (err) {
    return rejectWithValue(err.response?.data?.message || err.message);
  }
});

export const registerUser = createAsyncThunk('auth/register', async ({ name, email, password }, { rejectWithValue }) => {
  try {
    const { data } = await authRegister(name, email, password);
    setToken(data.token);
    return data.user;
  } catch (err) {
    return rejectWithValue(err.response?.data?.message || err.message);
  }
});

// A JWT is stateless, so logging out means the client forgets the token.
export const logoutUser = createAsyncThunk('auth/logout', async () => {
  clearToken();
});

// Server-side confirmation of the admin role. Rejects with `{ status, message }` so the slice can tell
// "you are not an admin" (403) and "your session is gone" (401) from "the server could not be reached".
export const checkAdmin = createAsyncThunk('auth/checkAdmin', async (_, { rejectWithValue }) => {
  try {
    const { data } = await axios.get('/api/admin/is-admin');
    return Boolean(data.isAdmin);
  } catch (err) {
    return rejectWithValue({ status: err.response?.status ?? null, message: err.response?.data?.message || err.message });
  }
});

// `adminStatus` drives the /admin gate: 'idle' (nobody to check), 'checking', 'admin', 'denied', or 'error' (check failed).
const adminStatusFor = (user) => (user ? (user.role === 'admin' ? 'admin' : 'denied') : 'idle');

const initialState = {
  user: null,
  isAdmin: false,
  adminStatus: 'idle',
  status: 'idle',
  error: null,
  isBootstrapped: false,
};

const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    setUser: (state, action) => {
      state.user = action.payload;
      state.isAdmin = action.payload?.role === 'admin';
      state.adminStatus = adminStatusFor(action.payload);
    },
    setIsAdmin: (state, action) => {
      state.isAdmin = Boolean(action.payload);
      state.adminStatus = state.isAdmin ? 'admin' : 'denied';
    },
    clearAuth: (state) => {
      state.user = null;
      state.isAdmin = false;
      state.adminStatus = 'idle';
      state.error = null;
    },
  },
  extraReducers: (builder) => {
    builder
      // Bootstrap
      .addCase(bootstrapAuth.pending, (state) => {
        state.adminStatus = 'checking';
      })
      .addCase(bootstrapAuth.fulfilled, (state, action) => {
        state.user = action.payload;
        state.isAdmin = action.payload?.role === 'admin';
        state.adminStatus = adminStatusFor(action.payload);
        state.isBootstrapped = true;
      })
      .addCase(bootstrapAuth.rejected, (state) => {
        state.user = null;
        state.isAdmin = false;
        state.adminStatus = 'idle';
        state.isBootstrapped = true;
      })
      // Login
      .addCase(loginUser.pending, (state) => {
        state.status = 'loading';
        state.error = null;
      })
      .addCase(loginUser.fulfilled, (state, action) => {
        state.status = 'succeeded';
        state.user = action.payload;
        state.isAdmin = action.payload?.role === 'admin';
        state.adminStatus = adminStatusFor(action.payload);
      })
      .addCase(loginUser.rejected, (state, action) => {
        state.status = 'failed';
        state.error = action.payload;
      })
      // Register
      .addCase(registerUser.pending, (state) => {
        state.status = 'loading';
        state.error = null;
      })
      .addCase(registerUser.fulfilled, (state, action) => {
        state.status = 'succeeded';
        state.user = action.payload;
        state.isAdmin = action.payload?.role === 'admin';
        state.adminStatus = adminStatusFor(action.payload);
      })
      .addCase(registerUser.rejected, (state, action) => {
        state.status = 'failed';
        state.error = action.payload;
      })
      // Logout
      .addCase(logoutUser.fulfilled, (state) => {
        state.user = null;
        state.isAdmin = false;
        state.adminStatus = 'idle';
        state.status = 'idle';
      })
      // Check Admin: only show the loading state when nothing is known yet, so a verified admin never sees a flash.
      .addCase(checkAdmin.pending, (state) => {
        if (state.adminStatus !== 'admin') state.adminStatus = 'checking';
      })
      .addCase(checkAdmin.fulfilled, (state, action) => {
        state.isAdmin = action.payload;
        state.adminStatus = action.payload ? 'admin' : 'denied';
      })
      .addCase(checkAdmin.rejected, (state, action) => {
        const status = action.payload?.status;
        state.isAdmin = false;
        if (status === 401) {
          // The token is no longer valid: treat the visitor as signed out so the login page shows.
          clearToken();
          state.user = null;
          state.adminStatus = 'idle';
        } else {
          state.adminStatus = status === 403 ? 'denied' : 'error';
        }
      });
  },
});

export const { setUser, setIsAdmin, clearAuth } = authSlice.actions;
export default authSlice.reducer;
