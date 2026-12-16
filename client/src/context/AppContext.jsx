import { createContext, useCallback, useContext, useEffect } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { withAuthHeader } from '../services/token.js';
import { useAppDispatch, useAppSelector } from '../store/hooks.js';
import {
  bootstrapAuth,
  checkAdmin,
  loginUser,
  logoutUser,
  registerUser,
} from '../store/slices/authSlice.js';
import { fetchShows } from '../store/slices/showsSlice.js';
import { clearFavorites, fetchFavorites } from '../store/slices/favoritesSlice.js';
import {
  selectAdminStatus,
  selectAuthReady,
  selectFavorites,
  selectIsAdmin,
  selectShows,
  selectUser,
} from '../store/index.js';

axios.defaults.baseURL = import.meta.env?.VITE_BASE_URL || '';
axios.interceptors.request.use(withAuthHeader);

export const AppContext = createContext(null);

export const AppProvider = ({ children }) => {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();

  const user = useAppSelector(selectUser);
  const isAdmin = useAppSelector(selectIsAdmin);
  const adminStatus = useAppSelector(selectAdminStatus);
  const authReady = useAppSelector(selectAuthReady);
  const shows = useAppSelector(selectShows);
  const favoriteMovies = useAppSelector(selectFavorites);

  // ── Auth helpers (delegating to Redux thunks) ──────────────────────────

  const login = async (email, password) => {
    return dispatch(loginUser({ email, password })).unwrap();
  };

  const register = async (name, email, password) => {
    return dispatch(registerUser({ name, email, password })).unwrap();
  };

  const logout = async () => {
    await dispatch(logoutUser());
    dispatch(clearFavorites());
    navigate('/');
  };

  // ── Admin verification ────────────────────────────────────────────────

  // Confirms the role with the server. The result lands in `adminStatus`; the /admin layout renders the
  // matching UI (skeleton, dashboard, 403 page or retry), so nothing is redirected from here.
  const fetchIsAdmin = useCallback(async () => {
    try {
      return await dispatch(checkAdmin()).unwrap();
    } catch {
      return false;
    }
  }, [dispatch]);

  // ── Data fetchers ─────────────────────────────────────────────────────

  const fetchShowsData = useCallback(async () => {
    dispatch(fetchShows());
  }, [dispatch]);

  const fetchFavouriteMovie = useCallback(async () => {
    dispatch(fetchFavorites());
  }, [dispatch]);

  // ── Bootstrap on mount ────────────────────────────────────────────────

  useEffect(() => {
    dispatch(bootstrapAuth());
    dispatch(fetchShows());
  }, [dispatch]);

  useEffect(() => {
    if (user) {
      dispatch(fetchFavorites());
    }
  }, [user, dispatch]);

  const value = {
    axios,
    user,
    navigate,
    isAdmin,
    adminStatus,
    authReady,
    shows,
    favoriteMovies,
    fetchFavouriteMovie,
    fetchIsAdmin,
    fetchShows: fetchShowsData,
    login,
    logout,
    register,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export const useAppContext = () => useContext(AppContext);
