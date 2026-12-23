
import { Suspense, lazy, useCallback, useEffect, type ReactNode } from 'react';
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
import { LanguageGate } from './components/LanguageChooser';
import { VoiceAssistantProvider } from './context/VoiceAssistantContext';
import { CommsProvider } from './context/CommsContext';
import { AskAiPage } from './pages/AskAiPage';
import {
  AdminLoginPage,
  FarmerLoginPage,
  FarmerRegisterPage,
} from './pages/AuthPages';
import { FarmerDashboard } from './pages/FarmerDashboard';
import { LandingPage } from './pages/LandingPage';
import type { AppRoute } from './types';
import { homeRouteFor } from './utils/roles';

// Pages load only when opened, so the first screen appears faster on slow phones and networks.
const AdminAnalyticsPage = lazy(() => import('./pages/AdminAnalyticsPage').then((m) => ({ default: m.AdminAnalyticsPage })));
const AdminAnnouncementsPage = lazy(() => import('./pages/AdminAnnouncementsPage').then((m) => ({ default: m.AdminAnnouncementsPage })));
const AdminCropsPage = lazy(() => import('./pages/AdminCropsPage').then((m) => ({ default: m.AdminCropsPage })));
const AdminFertilizersPage = lazy(() => import('./pages/AdminFertilizersPage').then((m) => ({ default: m.AdminFertilizersPage })));
const AdminDashboard = lazy(() => import('./pages/AdminDashboard').then((m) => ({ default: m.AdminDashboard })));
const AdminFarmersPage = lazy(() => import('./pages/AdminFarmersPage').then((m) => ({ default: m.AdminFarmersPage })));
const AdminManagePricesPage = lazy(() => import('./pages/AdminManagePricesPage').then((m) => ({ default: m.AdminManagePricesPage })));
const CropDetailPage = lazy(() => import('./pages/CropDetailPage').then((m) => ({ default: m.CropDetailPage })));
const CropsPage = lazy(() => import('./pages/CropsPage').then((m) => ({ default: m.CropsPage })));
const NotificationsPage = lazy(() => import('./pages/NotificationsPage').then((m) => ({ default: m.NotificationsPage })));
const OfflineAiPage = lazy(() => import('./pages/OfflineAiPage').then((m) => ({ default: m.OfflineAiPage })));
const PricesPage = lazy(() => import('./pages/PricesPage').then((m) => ({ default: m.PricesPage })));
const ScanPage = lazy(() => import('./pages/ScanPage').then((m) => ({ default: m.ScanPage })));
const SellProfitPage = lazy(() => import('./pages/SellProfitPage').then((m) => ({ default: m.SellProfitPage })));
const SowAdvicePage = lazy(() => import('./pages/SowAdvicePage').then((m) => ({ default: m.SowAdvicePage })));
const BuyerDashboard = lazy(() => import('./pages/BuyerDashboard').then((m) => ({ default: m.BuyerDashboard })));
const MessagesPage = lazy(() => import('./pages/MessagesPage').then((m) => ({ default: m.MessagesPage })));
const ConversationPage = lazy(() => import('./pages/ConversationPage').then((m) => ({ default: m.ConversationPage })));
const WeatherPage = lazy(() => import('./pages/WeatherPage').then((m) => ({ default: m.WeatherPage })));

function PageLoader() {
  return (
    <div className="flex min-h-[50vh] items-center justify-center" role="status" aria-label="Loading">
      <div className="h-10 w-10 animate-spin rounded-full border-4 border-green-200 border-t-green-700" />
    </div>
  );
}

function PublicOnlyRoute({ children }: { children: ReactNode }) {
  const { isAuthenticated, user } = useAuth();
  if (isAuthenticated && user) {
    return <Navigate to={homeRouteFor(user.role)} replace />;
  }
  return <>{children}</>;
}

function ProtectedFarmerRoute({ children }: { children: ReactNode }) {
  const { isAuthenticated, user } = useAuth();
  if (!isAuthenticated || !user) {
    return <Navigate to="/login" replace />;
  }
  if (user.role !== 'farmer') {
    return <Navigate to={homeRouteFor(user.role)} replace />;
  }
  return <AppShell>{children}</AppShell>;
}

/** Crop buyers, agriculture traders and middlemen. */
function ProtectedBuyerRoute({ children }: { children: ReactNode }) {
  const { isAuthenticated, user } = useAuth();
  if (!isAuthenticated || !user) {
    return <Navigate to="/login" replace />;
  }
  if (user.role !== 'buyer') {
    return <Navigate to={homeRouteFor(user.role)} replace />;
  }
  return <AppShell>{children}</AppShell>;
}

/** Chat with buyers / farmers: farmers and buyers only. */
function ProtectedChatRoute({ children }: { children: ReactNode }) {
  const { isAuthenticated, user } = useAuth();
  if (!isAuthenticated || !user) {
    return <Navigate to="/login" replace />;
  }
  if (user.role !== 'farmer' && user.role !== 'buyer') {
    return <Navigate to={homeRouteFor(user.role)} replace />;
  }
  return <AppShell>{children}</AppShell>;
}

function ProtectedAdminRoute({ children }: { children: ReactNode }) {
  const { isAuthenticated, user } = useAuth();
  if (!isAuthenticated || !user) {
    return <Navigate to="/login" replace />;
  }
  if (user.role !== 'admin') {
    return <Navigate to={homeRouteFor(user.role)} replace />;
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
    return <Navigate to={homeRouteFor(user.role)} replace />;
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
      <Suspense fallback={<PageLoader />}>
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
        {/* On-phone AI settings (Android app) - works without login or internet */}
        <Route path="/offline-ai" element={<OfflineAiPage />} />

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

        {/* Buyer / trader / middleman */}
        <Route
          path="/buyer"
          element={
            <ProtectedBuyerRoute>
              <BuyerDashboard />
            </ProtectedBuyerRoute>
          }
        />

        {/* Buyer <-> farmer chat and calls */}
        <Route
          path="/messages"
          element={
            <ProtectedChatRoute>
              <MessagesPage />
            </ProtectedChatRoute>
          }
        />
        <Route
          path="/messages/:id"
          element={
            <ProtectedChatRoute>
              <ConversationPage />
            </ProtectedChatRoute>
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
          path="/admin/fertilizers"
          element={
            <ProtectedAdminRoute>
              <AdminFertilizersPage />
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
      </Suspense>
    </>
  );
}

export default function App() {
  return (
    <LanguageProvider>
      <LanguageGate>
      <AuthProvider>
        <BrowserRouter>
          {/* Kisan voice assistant: one session for the whole app, so it can open pages. */}
          {/* Buyer <-> farmer chat socket and in-app audio calls (works on every page). */}
          <CommsProvider>
            <VoiceAssistantProvider>
              <AppRoutes />
            </VoiceAssistantProvider>
          </CommsProvider>
        </BrowserRouter>
      </AuthProvider>
      </LanguageGate>
    </LanguageProvider>
  );
}
