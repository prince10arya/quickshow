import { Link } from 'react-router-dom';

const EmptyState = ({ icon: Icon, title, description, actionTo, actionLabel }) => (
  <div className="page-gutter flex min-h-[70vh] flex-col items-center justify-center pt-18 text-center">
    {Icon && (
      <div className="grid h-14 w-14 place-items-center rounded-2xl bg-zinc-900 ring-1 ring-white/10">
        <Icon size={28} className="text-zinc-400" />
      </div>
    )}
    <h1 className="mt-5 text-xl font-semibold">{title}</h1>
    {description && <p className="mt-2 max-w-sm text-sm text-zinc-400">{description}</p>}
    {actionTo && (
      <Link to={actionTo} className="btn-primary mt-6 h-11 px-6 text-sm">
        {actionLabel}
      </Link>
    )}
  </div>
);

export default EmptyState;
