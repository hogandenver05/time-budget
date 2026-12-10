import { createBrowserRouter } from 'react-router-dom';
import WeeklyView from './pages/WeeklyView';
import ActivitiesPage from './pages/ActivitiesPage';
import DayDetailsPage from './pages/DayDetailsPage';
import ProfilePage from './pages/ProfilePage';
import { ProtectedRoute } from './components/ProtectedRoute';
import { AuthRedirect } from './components/AuthRedirect';
import { Layout } from './components/Layout';
import { Landing } from './pages/Landing';
import { useAuth } from './hooks/useAuth';

export const router = createBrowserRouter([
  {
    path: '/',
    element: <HomeRoute />,
  },
  {
    path: '/activities',
    element: (
      <ProtectedRoute>
        <Layout>
          <ActivitiesPage />
        </Layout>
      </ProtectedRoute>
    ),
  },
  {
    path: '/day/:dayIndex',
    element: (
      <ProtectedRoute>
        <Layout>
          <DayDetailsPage />
        </Layout>
      </ProtectedRoute>
    ),
  },
  {
    path: '/profile',
    element: (
      <ProtectedRoute>
        <Layout>
          <ProfilePage />
        </Layout>
      </ProtectedRoute>
    ),
  },
  {
    path: '/auth',
    element: <AuthRedirect />,
  },
  {
    path: '/landing',
    element: <Landing />,
  },
]);

function HomeRoute() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100vh' }}>
        <p>Loading...</p>
      </div>
    );
  }

  if (!user) {
    return <Landing />;
  }

  return (
    <ProtectedRoute>
      <Layout>
        <WeeklyView />
      </Layout>
    </ProtectedRoute>
  );
}

