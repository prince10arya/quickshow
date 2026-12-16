import Navbar from './components/Navbar';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import Home from './pages/Home';
import Movies from './pages/Movies';
import MovieDetails from './pages/MovieDetails';
import SeatLayout from './pages/SeatLayout';
import MyBookings from './pages/MyBookings';
import Favourite from './pages/Favourite';
import History from './pages/History';
import DummyPayment from './pages/DummyPayment';
import Login from './pages/Login';
import { Toaster } from 'react-hot-toast';
import Footer from './components/Footer';
import DashBoard from './pages/admin/DashBoard';
import Layout from './pages/admin/Layout';
import AddShow from './pages/admin/AddShow';
import ListShow from './pages/admin/ListShow';
import ListBookings from './pages/admin/ListBookings';
import { useAppContext } from './context/AppContext';
import Loading from './components/Loading';
import ChatLauncher from './components/ChatLauncher';
import CookieConsentToast from './components/CookieConsentToast';

const App = () => {
  const { pathname } = useLocation();
  const isAdminRoute = pathname.startsWith('/admin');
  const { adminStatus } = useAppContext();
  // The admin shell and the login page replace the site chrome. A signed-in non-admin sees the 403 page inside the normal chrome instead.
  const isAuthRoute = pathname === '/login';
  const hideSiteChrome = isAuthRoute || (isAdminRoute && adminStatus !== 'denied');

  return (
    <>
      <Toaster />
      <CookieConsentToast />
      {!hideSiteChrome && <Navbar />}
      <Routes>
        <Route path='/' element={<Home />} />
        <Route path='/movies' element={<Movies />} />
        <Route path='/movies/:id' element={<MovieDetails />} />
        <Route path='/movies/:id/book' element={<SeatLayout />} />
        <Route path='/movies/:id/:date' element={<SeatLayout />} />
        <Route path='/my-bookings' element={<MyBookings />} />
        <Route path='/favourites' element={<Favourite />} />
        <Route path='/history' element={<History />} />
        <Route path='/payment/:bookingId' element={<DummyPayment />} />
        <Route path='/login' element={<Login />} />
        <Route path='/loading/:nextUrl' element={<Loading />} />
        <Route path='/admin/*' element={<Layout />}>
          <Route index element={<DashBoard />} />
          <Route path='list-shows' element={<ListShow />} />
          <Route path='add-shows' element={<AddShow />} />
          <Route path='list-bookings' element={<ListBookings />} />
          <Route path='*' element={<Navigate to='/admin' replace />} />
        </Route>
      </Routes>
      {!hideSiteChrome && <ChatLauncher />}
      {!hideSiteChrome && <Footer />}
    </>
  );
};

export default App;
