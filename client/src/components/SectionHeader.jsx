import { Link } from 'react-router-dom';
import { ArrowRight } from '@phosphor-icons/react';

const SectionHeader = ({ title, as = 'h2', count, actionTo, actionLabel = 'View all' }) => {
  const Tag = as;
  return (
  <div className="mb-6 flex items-end justify-between gap-4">
    <Tag className="text-xl font-semibold tracking-tight md:text-2xl">
      {title}
      {count != null && <span className="ml-2 text-base font-normal text-zinc-500">{count}</span>}
    </Tag>
    {actionTo && (
      <Link
        to={actionTo}
        onClick={() => window.scrollTo(0, 0)}
        className="group inline-flex items-center gap-1.5 text-sm font-medium text-zinc-400 transition-colors hover:text-white"
      >
        {actionLabel}
        <ArrowRight size={16} className="transition-transform group-hover:translate-x-0.5" />
      </Link>
    )}
  </div>
  );
};

export default SectionHeader;
