import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useState, useRef, useEffect } from 'react';
import { List, X, Ticket, SignOut, ClockCounterClockwise } from '@phosphor-icons/react';
import { assets } from '../assets/assets';
import { useAppContext } from '../context/AppContext';

const navLinkClass = ({ isActive }) =>
  `rounded-full px-4 py-1.5 text-sm font-medium transition-colors ${
    isActive ? 'bg-white/10 text-white' : 'text-zinc-400 hover:text-white'
  }`;

const mobileLinkClass = ({ isActive }) =>
  `text-2xl font-semibold transition-colors ${isActive ? 'text-primary' : 'text-zinc-200 hover:text-white'}`;

const Navbar = () => {
  const { favoriteMovies, user, logout } = useAppContext();
  const [menuOpen, setMenuOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const accountRef = useRef(null);
  const navigate = useNavigate();
  const { pathname } = useLocation();

  const links = [
    { to: '/', label: 'Home', end: true },
    { to: '/movies', label: 'Movies' },
    favoriteMovies.length > 0 && { to: '/favourites', label: 'Favourites' },
    user && { to: '/history', label: 'History' },
  ].filter(Boolean);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Close menus on route change.
  useEffect(() => {
    setMenuOpen(false);
    setAccountOpen(false);
  }, [pathname]);

  useEffect(() => {
    document.body.style.overflow = menuOpen ? 'hidden' : '';
    return () => { document.body.style.overflow = ''; };
  }, [menuOpen]);

  useEffect(() => {
    const onPointer = (e) => {
      if (accountRef.current && !accountRef.current.contains(e.target)) setAccountOpen(false);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') { setAccountOpen(false); setMenuOpen(false); }
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  const initials = user?.name
    ? user.name.split(' ').map((n) => n[0]).join('').slice(0, 2).toUpperCase()
    : '?';

  const go = (to) => { navigate(to); setAccountOpen(false); };
  const toTop = () => window.scrollTo(0, 0);

  return (
    <>
    <header
      className={`page-gutter fixed inset-x-0 top-0 z-50 transition-[background-color,border-color] duration-200 border-b ${
        scrolled || menuOpen ? 'bg-zinc-950/85 backdrop-blur-md border-white/5' : 'bg-transparent border-transparent'
      }`}
    >
      <div className="flex h-18 items-center justify-between gap-4">
        <Link to="/" onClick={toTop} className="shrink-0" aria-label="QuickShow home">
          <img src={assets.logo} alt="QuickShow" className="h-7 w-auto md:h-8" />
        </Link>

        <nav aria-label="Primary" className="hidden md:flex items-center gap-1 rounded-full border border-white/10 bg-zinc-900/60 p-1 backdrop-blur">
          {links.map((l) => (
            <NavLink key={l.to} to={l.to} end={l.end} onClick={toTop} className={navLinkClass}>
              {l.label}
            </NavLink>
          ))}
        </nav>

        <div className="flex items-center gap-3">
          {!user ? (
            <button
              id="navbar-login-btn"
              onClick={() => navigate('/login')}
              className="btn-primary h-10 px-6 text-sm"
            >
              Log in
            </button>
          ) : (
            <div className="relative" ref={accountRef}>
              <button
                id="navbar-user-avatar"
                onClick={() => setAccountOpen((p) => !p)}
                aria-haspopup="menu"
                aria-expanded={accountOpen}
                aria-label="Account menu"
                className="grid h-10 w-10 place-items-center overflow-hidden rounded-full bg-zinc-800 text-sm font-semibold text-white ring-1 ring-white/10 transition hover:ring-white/30"
              >
                {user.image ? (
                  <img src={user.image} alt="" className="h-full w-full object-cover" />
                ) : (
                  initials
                )}
              </button>

              {accountOpen && (
                <div
                  role="menu"
                  className="absolute right-0 mt-2 w-56 origin-top-right overflow-hidden rounded-2xl border border-white/10 bg-zinc-900 p-1 shadow-2xl shadow-black/50"
                >
                  <div className="px-3 py-2.5">
                    <p className="truncate text-sm font-semibold text-white">{user.name}</p>
                    <p className="truncate text-xs text-zinc-400">{user.email}</p>
                  </div>
                  <div className="my-1 h-px bg-white/5" />
                  <button id="navbar-my-bookings" role="menuitem" onClick={() => go('/my-bookings')}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm text-zinc-300 transition-colors hover:bg-white/5 hover:text-white">
                    <Ticket size={18} /> My bookings
                  </button>
                  <button id="navbar-history" role="menuitem" onClick={() => go('/history')}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm text-zinc-300 transition-colors hover:bg-white/5 hover:text-white">
                    <ClockCounterClockwise size={18} /> Watch history
                  </button>
                  <div className="my-1 h-px bg-white/5" />
                  <button id="navbar-logout-btn" role="menuitem" onClick={() => { logout(); setAccountOpen(false); }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm text-red-400 transition-colors hover:bg-red-500/10">
                    <SignOut size={18} /> Sign out
                  </button>
                </div>
              )}
            </div>
          )}

          <button
            onClick={() => setMenuOpen((o) => !o)}
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={menuOpen}
            aria-controls="mobile-menu"
            className="grid h-10 w-10 place-items-center rounded-full text-white transition hover:bg-white/10 md:hidden"
          >
            {menuOpen ? <X size={24} /> : <List size={24} />}
          </button>
        </div>
      </div>

    </header>
      {menuOpen && (
        <nav
          id="mobile-menu"
          aria-label="Mobile"
          className="fixed inset-x-0 top-18 bottom-0 z-40 flex flex-col gap-6 bg-zinc-950 px-6 pt-10 md:hidden"
        >
          {links.map((l) => (
            <NavLink key={l.to} to={l.to} end={l.end} onClick={toTop} className={mobileLinkClass}>
              {l.label}
            </NavLink>
          ))}
        </nav>
      )}
    </>
  );
};

export default Navbar;
