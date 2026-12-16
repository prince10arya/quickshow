import { Link } from 'react-router-dom';
import { assets } from './../assets/assets';
import { openCookieSettings } from './CookieConsentToast';

const linkClass = 'text-zinc-400 transition-colors hover:text-white';

const Footer = () => (
  <footer className="page-gutter mt-12 border-t border-white/5 text-sm">
    <div className="flex flex-col justify-between gap-12 py-14 md:flex-row">
      <div className="md:max-w-sm">
        <img className="h-8 w-auto" src={assets.logo} alt="QuickShow" />
        <p className="mt-5 leading-relaxed text-zinc-400">
          QuickShow is your trusted ticket booking system for movies, events, and more. Enjoy a
          seamless and fast booking experience every time.
        </p>
        <div className="mt-6 flex items-center gap-2">
          <img
            src="https://raw.githubusercontent.com/prebuiltui/prebuiltui/refs/heads/main/assets/appDownload/googlePlayBtnBlack.svg"
            alt="Get it on Google Play"
            className="h-10 w-auto rounded-lg ring-1 ring-white/20"
          />
          <img
            src="https://raw.githubusercontent.com/prebuiltui/prebuiltui/refs/heads/main/assets/appDownload/appleStoreBtnBlack.svg"
            alt="Download on the App Store"
            className="h-10 w-auto rounded-lg ring-1 ring-white/20"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-12 md:gap-24">
        <div>
          <h2 className="mb-4 font-semibold text-white">Company</h2>
          <ul className="space-y-2.5">
            <li><Link to="/" onClick={() => window.scrollTo(0, 0)} className={linkClass}>Home</Link></li>
            <li><Link to="/about" className={linkClass}>About us</Link></li>
            <li><Link to="/contact" className={linkClass}>Contact us</Link></li>
            <li><Link to="/privacy-policy" className={linkClass}>Privacy policy</Link></li>
            <li>
              <button type="button" onClick={openCookieSettings} className={`${linkClass} cursor-pointer text-left`}>
                Cookie settings
              </button>
            </li>
          </ul>
        </div>
        <div>
          <h2 className="mb-4 font-semibold text-white">Get in touch</h2>
          <ul className="space-y-2.5 text-zinc-400">
            <li>+1-234-567-890</li>
            <li>contact@example.com</li>
          </ul>
        </div>
      </div>
    </div>

    <div className="flex flex-col items-center justify-between gap-2 border-t border-white/5 py-6 text-xs text-zinc-500 sm:flex-row">
      <p>© {new Date().getFullYear()} QuickShow. All rights reserved.</p>
      <p>Made by Prince</p>
    </div>
  </footer>
);

export default Footer;
