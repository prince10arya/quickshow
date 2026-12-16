import { Skeleton } from './ui';

// Placeholder for the whole admin shell while the session / admin role is being confirmed.
// Matches the real layout so nothing jumps when it resolves, and never hints at a 403.
const AdminGateSkeleton = () => (
  <div role="status" aria-busy="true" aria-label="Checking access" className="min-h-screen bg-[#09090b] lg:flex">
    <aside className="hidden h-screen w-60 shrink-0 border-r border-white/10 bg-zinc-950 p-5 lg:block">
      <Skeleton className="h-7 w-32" />
      <div className="mt-10 space-y-2">
        {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-10 w-full" />)}
      </div>
    </aside>
    <div className="min-w-0 flex-1">
      <div className="flex h-14 items-center justify-between border-b border-white/10 px-4 sm:px-6 lg:h-16 lg:px-8">
        <Skeleton className="h-5 w-32" />
        <Skeleton className="h-10 w-10 rounded-full" />
      </div>
      <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        <Skeleton className="h-8 w-48" />
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28 rounded-2xl" />)}
        </div>
        <Skeleton className="h-72 rounded-2xl" />
      </div>
    </div>
    <span className="sr-only">Checking your access</span>
  </div>
);

export default AdminGateSkeleton;
