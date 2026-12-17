
import { useCallback, useEffect, type ReactNode } from 'react';
import {
  BrowserRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LanguageProvider } from './context/LanguageContext';
import { VoiceAssistantProvider } from './context/VoiceAssistantContext';
import { AdminAnalyticsPage } from './pages/AdminAnalyticsPage';
import { AdminAnnouncementsPage } from './pages/AdminAnnouncementsPage';
import { AdminCropsPage } from './pages/AdminCropsPage';
import { AdminDashboard } from './pages/AdminDashboard';
import { AdminFarmersPage } from './pages/AdminFarmersPage';
import { AdminManagePricesPage } from './pages/AdminManagePricesPage';
import { AskAiPage } from './pages/AskAiPage';
import {
  AdminLoginPage,
  FarmerLoginPage,
  FarmerRegisterPage,
} from './pages/AuthPages';
import { CropDetailPage } from './pages/CropDetailPage';
import { CropsPage } from './pages/CropsPage';
import { FarmerDashboard } from './pages/FarmerDashboard';
import { LandingPage } from './pages/LandingPage';
import { NotificationsPage } from './pages/NotificationsPage';
import { PricesPage } from './pages/PricesPage';
import { ScanPage } from './pages/ScanPage';
import { SellProfitPage } from './pages/SellProfitPage';
import { SowAdvicePage } from './pages/SowAdvicePage';
import { WeatherPage } from './pages/WeatherPage';
import type { AppRoute } from './types';

function PublicOnlyRoute({ children }: { children: ReactNode }) {
  const { isAuthenticated, user } = useAuth();
  if (isAuthenticated && user) {
    return <Navigate to={user.role === 'admin' ? '/admin' : '/dashboard'} replace />;
  }
  return <>{children}</>;
}

function ProtectedFarmerRoute({ children }: { children: ReactNode }) {
  const { isAuthenticated, user } = useAuth();
  if (!isAuthenticated || !user) {
    return <Navigate to="/login" replace />;
  }
  if (user.role === 'admin') {
    return <Navigate to="/admin" replace />;
  }
  return <AppShell>{children}</AppShell>;
}

function ProtectedAdminRoute({ children }: { children: ReactNode }) {
  const { isAuthenticated, user } = useAuth();
  if (!isAuthenticated || !user) {
    return <Navigate to="/login" replace />;
  }
  if (user.role !== 'admin') {
    return <Navigate to="/dashboard" replace />;
  }
  return <AppShell>{children}</AppShell>;
}

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [pathname]);
  return null;
}

function FallbackRoute() {
  const { isAuthenticated, user } = useAuth();
  if (isAuthenticated && user) {
    return <Navigate to={user.role === 'admin' ? '/admin' : '/dashboard'} replace />;
  }
  return <Navigate to="/" replace />;
}

function AppRoutes() {
  const routerNavigate = useNavigate();
  const navigate = useCallback(
    (route: AppRoute) => {
      routerNavigate(route);
    },
    [routerNavigate]
  );

  return (
    <>
      <ScrollToTop />
      <Routes>
        {/* Public Routes */}
        <Route
          path="/"
          element={
            <PublicOnlyRoute>
              <LandingPage />
            </PublicOnlyRoute>
          }
        />
        <Route
          path="/login"
          element={
            <PublicOnlyRoute>
              <FarmerLoginPage />
            </PublicOnlyRoute>
          }
        />
        <Route
          path="/register"
          element={
            <PublicOnlyRoute>
              <FarmerRegisterPage />
            </PublicOnlyRoute>
          }
        />
        <Route
          path="/admin/login"
          element={
            <PublicOnlyRoute>
              <AdminLoginPage />
            </PublicOnlyRoute>
          }
        />

        {/* Public AI Assistant - login is not required */}
        <Route path="/ask-ai" element={<AskAiPage />} />

        {/* Protected Farmer Routes */}
        <Route
          path="/dashboard"
          element={
            <ProtectedFarmerRoute>
              <FarmerDashboard navigate={navigate} />
            </ProtectedFarmerRoute>
          }
        />
        <Route
          path="/scan"
          element={
            <ProtectedFarmerRoute>
              <ScanPage />
            </ProtectedFarmerRoute>
          }
        />
        <Route
          path="/prices"
          element={
            <ProtectedFarmerRoute>
              <PricesPage />
            </ProtectedFarmerRoute>
          }
        />
        <Route
          path="/sell-profit"
          element={
            <ProtectedFarmerRoute>
              <SellProfitPage />
            </ProtectedFarmerRoute>
          }
        />
        <Route
          path="/crops"
          element={
            <ProtectedFarmerRoute>
              <CropsPage />
            </ProtectedFarmerRoute>
          }
        />
        <Route
          path="/crops/:id"
          element={
            <ProtectedFarmerRoute>
              <CropDetailPage />
            </ProtectedFarmerRoute>
          }
        />
        <Route
          path="/sow"
          element={
            <ProtectedFarmerRoute>
              <SowAdvicePage />
            </ProtectedFarmerRoute>
          }
        />
        <Route
          path="/weather"
          element={
            <ProtectedFarmerRoute>
              <WeatherPage />
            </ProtectedFarmerRoute>
          }
        />
        <Route
          path="/notifications"
          element={
            <ProtectedFarmerRoute>
              <NotificationsPage />
            </ProtectedFarmerRoute>
          }
        />

        {/* Protected Admin Routes */}
        <Route
          path="/admin"
          element={
            <ProtectedAdminRoute>
              <AdminDashboard />
            </ProtectedAdminRoute>
          }
        />
        <Route
          path="/admin/farmers"
          element={
            <ProtectedAdminRoute>
              <AdminFarmersPage />
            </ProtectedAdminRoute>
          }
        />
        <Route
          path="/admin/crops"
          element={
            <ProtectedAdminRoute>
              <AdminCropsPage />
            </ProtectedAdminRoute>
          }
        />
        <Route
          path="/admin/prices"
          element={
            <ProtectedAdminRoute>
              <AdminManagePricesPage />
            </ProtectedAdminRoute>
          }
        />
        <Route
          path="/admin/announcements"
          element={
            <ProtectedAdminRoute>
              <AdminAnnouncementsPage />
            </ProtectedAdminRoute>
          }
        />
        <Route
          path="/admin/analytics"
          element={
            <ProtectedAdminRoute>
              <AdminAnalyticsPage />
            </ProtectedAdminRoute>
          }
        />

        {/* Catch-all */}
        <Route path="*" element={<FallbackRoute />} />
      </Routes>
    </>
  );
}

export default function App() {
  return (
    <LanguageProvider>
      <AuthProvider>
        <BrowserRouter>
          {/* Kisan voice assistant: one session for the whole app, so it can open pages. */}
          <VoiceAssistantProvider>
            <AppRoutes />
          </VoiceAssistantProvider>
        </BrowserRouter>
      </AuthProvider>
    </LanguageProvider>
  );
}
