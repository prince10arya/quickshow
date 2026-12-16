import { Link } from 'react-router-dom';
import { ShieldSlash } from '@phosphor-icons/react';
import { useAppContext } from '../context/AppContext';

// Shown at /admin/* to a signed-in user who is not an admin. Rendered inside the normal site chrome.
const NotAuthorized = () => {
  const { user, logout, navigate } = useAppContext();

  const switchAccount = async () => {
    await logout();
    navigate('/admin');
  };

  return (
    <main className="page-gutter flex min-h-[80vh] flex-col items-center justify-center pb-16 pt-28 text-center">
      <div className="grid h-14 w-14 place-items-center rounded-2xl bg-zinc-900 ring-1 ring-white/10">
        <ShieldSlash size={28} className="text-primary" aria-hidden="true" />
      </div>
      <p className="mt-5 text-xs font-medium uppercase tracking-wider text-zinc-500">Error 403</p>
      <h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">You are not authorized to view this page</h1>
      <p className="mt-3 max-w-lg text-sm text-zinc-400">
        {user?.email
          ? <>The admin area is limited to administrators, and <span className="whitespace-nowrap text-zinc-200">{user.email}</span> does not have admin access.</>
          : 'The admin area is limited to administrators, and your account does not have admin access.'}
      </p>
      <div className="mt-7 flex w-full max-w-xs flex-col gap-3 sm:w-auto sm:max-w-none sm:flex-row">
        <Link to="/" replace className="btn-primary h-11 px-6 text-sm">
          Back to home
        </Link>
        <button type="button" onClick={switchAccount} className="btn-ghost h-11 px-6 text-sm">
          Switch account
        </button>
      </div>
    </main>
  );
};

export default NotAuthorized;
