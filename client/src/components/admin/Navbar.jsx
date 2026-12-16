import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowSquareOut, CaretDown, SignOut } from '@phosphor-icons/react';
import { assets } from '../../assets/assets';
import { useAppContext } from '../../context/AppContext';
import adminNav from './adminNav';
import { Avatar } from './ui';

const AccountMenu = () => {
  const { user, logout } = useAppContext();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Account menu"
        onClick={() => setOpen((o) => !o)}
        className="flex h-10 cursor-pointer items-center gap-2 rounded-full border border-white/10 bg-white/5 py-1 pl-1 pr-3 transition-colors hover:bg-white/10"
      >
        <Avatar name={user?.name} image={user?.image} className="h-8 w-8 text-[11px]" />
        <span className="hidden max-w-32 truncate text-sm font-medium text-zinc-100 sm:block">{user?.name || 'Admin'}</span>
        <CaretDown size={12} className="text-zinc-500" aria-hidden="true" />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-12 z-50 w-64 rounded-2xl border border-white/10 bg-zinc-900 p-2 shadow-xl shadow-black/40">
          <div className="px-3 py-2">
            <p className="truncate text-sm font-medium text-zinc-100">{user?.name || 'Admin'}</p>
            {user?.email && <p className="truncate text-xs text-zinc-500">{user.email}</p>}
          </div>
          <div className="my-1 h-px bg-white/10" />
          <Link
            role="menuitem"
            to="/"
            onClick={() => setOpen(false)}
            className="flex h-10 items-center gap-3 rounded-lg px-3 text-sm text-zinc-300 hover:bg-white/5"
          >
            <ArrowSquareOut size={16} aria-hidden="true" /> Back to site
          </Link>
          <button
            type="button"
            role="menuitem"
            onClick={() => { setOpen(false); logout(); }}
            className="flex h-10 w-full cursor-pointer items-center gap-3 rounded-lg px-3 text-left text-sm text-zinc-300 hover:bg-white/5"
          >
            <SignOut size={16} aria-hidden="true" /> Log out
          </button>
        </div>
      )}
    </div>
  );
};

const Navbar = () => {
  const { pathname } = useLocation();
  const current = adminNav.find((item) => item.path === pathname.replace(/\/$/, ''))?.label ?? 'Admin';

  return (
    <div className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-white/10 bg-zinc-950/85 px-4 backdrop-blur-md sm:px-6 lg:h-16 lg:px-8">
      <Link to="/admin" aria-label="QuickShow admin home" className="shrink-0 lg:hidden">
        <img src={assets.logo} alt="QuickShow" className="h-6 w-auto" />
      </Link>
      <p className="hidden text-sm text-zinc-500 lg:block">
        Admin <span aria-hidden="true" className="px-1.5 text-zinc-700">/</span>
        <span className="font-medium text-zinc-200">{current}</span>
      </p>
      <div className="flex items-center gap-2">
        <Link to="/" className="btn-ghost hidden h-10 px-4 text-sm sm:inline-flex lg:hidden">
          <ArrowSquareOut size={16} aria-hidden="true" />
          View site
        </Link>
        <AccountMenu />
      </div>
    </div>
  );
};

export default Navbar;
