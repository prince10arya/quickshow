import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Eye, EyeSlash, WarningCircle, ArrowLeft } from '@phosphor-icons/react';
import { useAppContext } from '../context/AppContext';
import { assets } from '../assets/assets';
import AuthHero from '../components/AuthHero';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const COPY = {
  login: {
    title: 'Welcome back',
    sub: 'Sign in to see your bookings and saved movies.',
    submit: 'Sign in',
    switchText: "Don't have an account?",
    switchTo: 'Create one',
  },
  register: {
    title: 'Create your account',
    sub: 'Book faster and keep your favourite movies in one place.',
    submit: 'Create account',
    switchText: 'Already have an account?',
    switchTo: 'Sign in',
  },
};

const inputClass = (invalid) =>
  `h-11 w-full rounded-lg border bg-white/5 px-3.5 text-sm text-zinc-100 outline-none transition-colors placeholder:text-zinc-500 focus-visible:outline-none focus:ring-2 ${
    invalid ? 'border-rose-500/70 focus:ring-rose-500/25' : 'border-white/10 focus:border-primary/60 focus:ring-primary/25'
  }`;

const Field = ({ id, label, error, hint, children }) => (
  <div>
    <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-zinc-200">{label}</label>
    {children}
    {error ? (
      <p id={`${id}-msg`} className="mt-1.5 flex items-start gap-1.5 text-xs text-rose-300">
        <WarningCircle size={14} weight="fill" className="mt-px shrink-0" aria-hidden="true" />
        {error}
      </p>
    ) : hint ? (
      <p id={`${id}-msg`} className="mt-1.5 text-xs text-zinc-500">{hint}</p>
    ) : null}
  </div>
);

const Login = ({ redirectTo = '/' }) => {
  const [tab, setTab] = useState('login'); // 'login' | 'register'
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [touched, setTouched] = useState({ name: false, email: false, password: false });
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [serverError, setServerError] = useState('');
  const { login, register, navigate } = useAppContext();
  const copy = COPY[tab];

  const validate = () => {
    const errs = {};
    if (tab === 'register' && form.name.trim().length < 2) errs.name = 'Enter your full name (at least 2 characters).';
    if (!form.email.trim()) errs.email = 'Email address is required.';
    else if (!EMAIL_RE.test(form.email)) errs.email = 'Enter a valid email address, like name@domain.com.';
    if (!form.password) errs.password = 'Password is required.';
    else if (form.password.length < 6) errs.password = 'Password must be at least 6 characters.';
    return errs;
  };

  const errors = validate();
  const show = (field) => (touched[field] ? errors[field] : undefined);

  const handle = (e) => {
    setForm((f) => ({ ...f, [e.target.name]: e.target.value }));
    if (serverError) setServerError('');
  };

  const blur = (field) => () => setTouched((t) => ({ ...t, [field]: true }));

  const submit = async (e) => {
    e.preventDefault();
    setTouched({ name: true, email: true, password: true });
    if (Object.keys(errors).length > 0) return;

    setLoading(true);
    setServerError('');
    try {
      if (tab === 'login') await login(form.email, form.password);
      else await register(form.name, form.email, form.password);
      navigate(redirectTo);
    } catch (err) {
      const msg = err?.response?.data?.message || 'Authentication failed. Please try again.';
      setServerError(msg);
    } finally {
      setLoading(false);
    }
  };

  const switchTab = (next) => {
    setTab(next);
    setTouched({ name: false, email: false, password: false });
    setServerError('');
  };

  return (
    <div className="grid min-h-dvh bg-zinc-950 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
      <AuthHero />

      <main className="flex flex-col px-6 py-8 sm:px-12 lg:py-10">
        <div className="flex items-center justify-between">
          <Link to="/" aria-label="QuickShow home" className="lg:invisible">
            <img src={assets.logo} alt="QuickShow" className="h-7" />
          </Link>
          <Link to="/" className="inline-flex items-center gap-1.5 text-sm text-zinc-400 transition-colors hover:text-white">
            <ArrowLeft size={14} aria-hidden="true" />
            Back to home
          </Link>
        </div>

        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">
          <div role="tablist" aria-label="Account" className="mb-8 grid grid-cols-2 gap-1 rounded-xl bg-white/5 p-1 ring-1 ring-inset ring-white/10">
            {['login', 'register'].map((t) => (
              <button
                key={t}
                type="button"
                role="tab"
                id={`auth-tab-${t}`}
                aria-selected={tab === t}
                aria-controls="auth-panel"
                onClick={() => switchTab(t)}
                className={`h-9 cursor-pointer rounded-lg text-sm font-medium transition-colors ${tab === t ? 'bg-zinc-800 text-white shadow-sm ring-1 ring-white/10' : 'text-zinc-400 hover:text-zinc-100'}`}
              >
                {t === 'login' ? 'Sign in' : 'Register'}
              </button>
            ))}
          </div>

          <div id="auth-panel" role="tabpanel" aria-labelledby={`auth-tab-${tab}`}>
            <h1 className="text-3xl font-semibold tracking-tight text-white">{copy.title}</h1>
            <p className="mt-2 text-sm text-zinc-400">{copy.sub}</p>

            {serverError && (
              <div role="alert" className="mt-6 flex items-start gap-2.5 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200">
                <WarningCircle size={18} weight="fill" className="mt-px shrink-0 text-rose-400" aria-hidden="true" />
                {serverError}
              </div>
            )}

            <form onSubmit={submit} noValidate className="mt-6 space-y-4">
              {tab === 'register' && (
                <Field id="auth-name" label="Full name" error={show('name')}>
                  <input
                    id="auth-name" name="name" type="text" autoComplete="name" value={form.name}
                    onChange={handle} onBlur={blur('name')} placeholder="Your name"
                    aria-invalid={Boolean(show('name'))} aria-describedby={show('name') ? 'auth-name-msg' : undefined}
                    className={inputClass(show('name'))}
                  />
                </Field>
              )}

              <Field id="auth-email" label="Email address" error={show('email')}>
                <input
                  id="auth-email" name="email" type="email" autoComplete="email" value={form.email}
                  onChange={handle} onBlur={blur('email')} placeholder="you@example.com"
                  aria-invalid={Boolean(show('email'))} aria-describedby={show('email') ? 'auth-email-msg' : undefined}
                  className={inputClass(show('email'))}
                />
              </Field>

              <Field id="auth-password" label="Password" error={show('password')} hint={tab === 'register' ? 'Use at least 6 characters.' : undefined}>
                <div className="relative">
                  <input
                    id="auth-password" name="password" type={showPassword ? 'text' : 'password'}
                    autoComplete={tab === 'login' ? 'current-password' : 'new-password'} value={form.password}
                    onChange={handle} onBlur={blur('password')} placeholder="Enter your password"
                    aria-invalid={Boolean(show('password'))} aria-describedby={show('password') || tab === 'register' ? 'auth-password-msg' : undefined}
                    className={`${inputClass(show('password'))} pr-11`}
                  />
                  <button
                    id="auth-toggle-password" type="button" onClick={() => setShowPassword((s) => !s)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword}
                    className="absolute right-1.5 top-1/2 grid h-8 w-8 -translate-y-1/2 cursor-pointer place-items-center rounded-md text-zinc-400 transition-colors hover:text-zinc-100"
                  >
                    {showPassword ? <EyeSlash size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                  </button>
                </div>
              </Field>

              <button id="auth-submit" type="submit" disabled={loading} className="btn-primary mt-2 h-11 w-full text-sm">
                {loading ? 'Please wait…' : copy.submit}
              </button>
            </form>

            <p className="mt-6 text-center text-sm text-zinc-400">
              {copy.switchText}{' '}
              <button type="button" onClick={() => switchTab(tab === 'login' ? 'register' : 'login')} className="cursor-pointer font-medium text-primary hover:underline">
                {copy.switchTo}
              </button>
            </p>
          </div>
        </div>
      </main>
    </div>
  );
};

export default Login;
