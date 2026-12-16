import { ListBullets, PlusSquare, SquaresFour, Ticket } from '@phosphor-icons/react';

// Single source for the sidebar, the mobile tab bar and the top bar breadcrumb.
const adminNav = [
  { label: 'Dashboard', short: 'Dashboard', path: '/admin', icon: SquaresFour },
  { label: 'Shows', short: 'Shows', path: '/admin/list-shows', icon: ListBullets },
  { label: 'Add show', short: 'Add show', path: '/admin/add-shows', icon: PlusSquare },
  { label: 'Bookings', short: 'Bookings', path: '/admin/list-bookings', icon: Ticket },
];

export default adminNav;
