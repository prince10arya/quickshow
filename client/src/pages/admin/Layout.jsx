import { Suspense, useEffect } from 'react';
import { Outlet } from 'react-router-dom';
import Navbar from '../../components/admin/Navbar';
import SideBar from '../../components/admin/SideBar';
import AdminGateSkeleton from '../../components/admin/AdminGateSkeleton';
import { ErrorState, Skeleton } from '../../components/admin/ui';
import { useAppContext } from '../../context/AppContext';
import Login from '../Login';
import NotAuthorized from '../NotAuthorized';

const PageFallback = () => (
  <div role="status" aria-label="Loading page" className="space-y-6">
    <Skeleton className="h-8 w-48" />
    <Skeleton className="h-72 rounded-2xl" />
  </div>
);

// Gate for every /admin/* route:
//   still resolving the session or the role -> shell skeleton (so the 403 never flashes for real admins)
//   signed out                              -> login page, back to /admin afterwards
//   signed in, not an admin                 -> 403 page (App renders it inside the site chrome)
//   role check failed (network / 5xx)       -> retry, not a false "not authorized"
//   admin                                   -> the admin shell
const Layout = () => {
  const { user, adminStatus, authReady, fetchIsAdmin } = useAppContext();
  const userId = user?._id ?? user?.id ?? null;
  const roleIsAdmin = user?.role === 'admin';

  // The role in the session is an optimistic hint; the server has the final word (and may have revoked it).
  useEffect(() => {
    if (userId && roleIsAdmin) fetchIsAdmin();
  }, [userId, roleIsAdmin, fetchIsAdmin]);

  if (!authReady || adminStatus === 'checking') return <AdminGateSkeleton />;
  if (!user) return <Login redirectTo='/admin' />;
  if (adminStatus === 'denied') return <NotAuthorized />;
  if (adminStatus === 'error') {
    return (
      <div className="grid min-h-screen place-items-center px-4">
        <div className="w-full max-w-md">
          <ErrorState
            title="Could not confirm your access"
            message="The server did not answer the admin check. This is not a permissions problem; try again."
            onRetry={fetchIsAdmin}
          />
        </div>
      </div>
    );
  }
  if (adminStatus !== 'admin') return <AdminGateSkeleton />;

  return (
    <div className="min-h-screen bg-[#09090b] lg:flex">
      <a
        href="#admin-main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-full focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-semibold"
      >
        Skip to content
      </a>
      <SideBar />
      <div className="flex min-w-0 flex-1 flex-col">
        <Navbar />
        <main id="admin-main" className="mx-auto w-full max-w-7xl flex-1 px-4 pb-28 pt-6 sm:px-6 lg:px-8 lg:pb-12 lg:pt-8">
          <Suspense fallback={<PageFallback />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  );
};

export default Layout;
