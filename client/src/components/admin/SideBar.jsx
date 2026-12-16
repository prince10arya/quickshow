import { Link, NavLink } from 'react-router-dom';
import { ArrowSquareOut } from '@phosphor-icons/react';
import { assets } from '../../assets/assets';
import adminNav from './adminNav';

const desktopLink = ({ isActive }) =>
  `group relative flex h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors ${
    isActive ? 'bg-white/[0.08] text-white' : 'text-zinc-400 hover:bg-white/5 hover:text-zinc-100'
  }`;

const tabLink = ({ isActive }) =>
  `flex min-h-14 flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
    isActive ? 'text-white' : 'text-zinc-500 hover:text-zinc-200'
  }`;

const SideBar = () => (
  <>
    {/* Desktop: fixed rail with the primary navigation. */}
    <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-white/10 bg-zinc-950 lg:flex">
      <div className="flex h-16 items-center border-b border-white/10 px-5">
        <Link to="/admin" aria-label="QuickShow admin home">
          <img src={assets.logo} alt="QuickShow" className="h-7 w-auto" />
        </Link>
      </div>
      <nav aria-label="Admin" className="flex-1 px-3 py-4">
        <p className="px-3 pb-2 text-[11px] font-medium uppercase tracking-wider text-zinc-500">Manage</p>
        <ul className="space-y-1">
          {adminNav.map((link) => (
            <li key={link.path}>
              <NavLink end to={link.path} className={desktopLink}>
                {({ isActive }) => (
                  <>
                    {isActive && <span aria-hidden="true" className="absolute inset-y-2 left-0 w-0.5 rounded-full bg-primary" />}
                    <link.icon size={18} weight={isActive ? 'fill' : 'regular'} className={isActive ? 'text-primary' : ''} aria-hidden="true" />
                    {link.label}
                  </>
                )}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      <div className="border-t border-white/10 p-3">
        <Link
          to="/"
          className="flex h-10 items-center gap-3 rounded-lg px-3 text-sm text-zinc-400 transition-colors hover:bg-white/5 hover:text-zinc-100"
        >
          <ArrowSquareOut size={18} aria-hidden="true" />
          Back to site
        </Link>
      </div>
    </aside>

    {/* Below lg: tab bar pinned to the bottom, within thumb reach. */}
    <nav
      aria-label="Admin"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-zinc-950/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden"
    >
      <ul className="grid grid-cols-4">
        {adminNav.map((link) => (
          <li key={link.path}>
            <NavLink end to={link.path} className={tabLink}>
              {({ isActive }) => (
                <>
                  <link.icon size={22} weight={isActive ? 'fill' : 'regular'} className={isActive ? 'text-primary' : ''} aria-hidden="true" />
                  {link.short}
                </>
              )}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  </>
);

export default SideBar;
