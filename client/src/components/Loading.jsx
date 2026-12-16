import { useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';

const Loading = ({ className = '', label = 'Loading' }) => {
  const { nextUrl } = useParams();
  const navigate = useNavigate();

  useEffect(() => {
    if (!nextUrl) return;
    const id = setTimeout(() => navigate('/' + nextUrl), 8000);
    return () => clearTimeout(id);
  }, [nextUrl, navigate]);

  return (
    <div role="status" className={`grid min-h-[70vh] place-items-center ${className}`}>
      <div className="flex flex-col items-center gap-4">
        <span className="h-10 w-10 animate-spin rounded-full border-2 border-white/10 border-t-primary motion-reduce:animate-[spin_2s_linear_infinite]" />
        <span className="text-sm text-zinc-400">{nextUrl ? 'Confirming your booking…' : label}</span>
      </div>
    </div>
  );
};

export default Loading;
