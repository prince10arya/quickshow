import { useCallback, useEffect, useState } from 'react';
import { useAppContext } from '../../context/AppContext';
import { useAppDispatch } from '../../store/hooks';
import { setIsAdmin } from '../../store/slices/authSlice';

/**
 * GETs an admin endpoint and tracks `loading | success | error`.
 * Previous data is kept while `reload()` runs, so a refresh never blanks the page.
 * A 403 from any admin endpoint means the role was revoked: the gate then swaps to the 403 page.
 */
const useAdminResource = (url) => {
  const { axios } = useAppContext();
  const dispatch = useAppDispatch();
  const [state, setState] = useState({ data: null, status: 'loading', error: null });
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setState((prev) => ({ ...prev, status: 'loading', error: null }));
    axios
      .get(url, { signal: controller.signal })
      .then(({ data }) => {
        if (data?.success === false) throw new Error(data.message || 'The server rejected the request.');
        setState({ data, status: 'success', error: null });
      })
      .catch((err) => {
        if (axios.isCancel(err)) return;
        if (err.response?.status === 403) dispatch(setIsAdmin(false));
        setState((prev) => ({
          data: prev.data,
          status: 'error',
          error: err.response?.data?.message || err.message || 'Something went wrong.',
        }));
      });
    return () => controller.abort();
  }, [axios, dispatch, url, nonce]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  return { ...state, reload, isRefreshing: state.status === 'loading' && state.data !== null };
};

export default useAdminResource;
