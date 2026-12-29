import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { AppProviders } from './components/providers/AppProviders.tsx';
import { LoadingState } from './components/ui/StateViews.tsx';
import { PublicLayout } from './layouts/PublicLayout.tsx';
import { WorkspaceLayout } from './layouts/WorkspaceLayout.tsx';

const LandingPage = lazy(() =>
  import('./pages/LandingPage.tsx').then((m) => ({ default: m.LandingPage })),
);
const RegisterPage = lazy(() =>
  import('./pages/RegisterPage.tsx').then((m) => ({ default: m.RegisterPage })),
);
const LoginPage = lazy(() =>
  import('./pages/LoginPage.tsx').then((m) => ({ default: m.LoginPage })),
);
const DashboardPage = lazy(() =>
  import('./pages/DashboardPage.tsx').then((m) => ({ default: m.DashboardPage })),
);
const DeveloperProfilePage = lazy(() =>
  import('./pages/DeveloperProfilePage.tsx').then((m) => ({ default: m.DeveloperProfilePage })),
);
const EditProfilePage = lazy(() =>
  import('./pages/EditProfilePage.tsx').then((m) => ({ default: m.EditProfilePage })),
);
const ProjectPortfolioPage = lazy(() =>
  import('./pages/ProjectPortfolioPage.tsx').then((m) => ({ default: m.ProjectPortfolioPage })),
);
const ProjectDetailPage = lazy(() =>
  import('./pages/ProjectDetailPage.tsx').then((m) => ({ default: m.ProjectDetailPage })),
);
const DeveloperDiscoveryPage = lazy(() =>
  import('./pages/DeveloperDiscoveryPage.tsx').then((m) => ({ default: m.DeveloperDiscoveryPage })),
);
const ConnectionsPage = lazy(() =>
  import('./pages/ConnectionsPage.tsx').then((m) => ({ default: m.ConnectionsPage })),
);
const TechnicalBlogsPage = lazy(() =>
  import('./pages/TechnicalBlogsPage.tsx').then((m) => ({ default: m.TechnicalBlogsPage })),
);
const BlogEditorPage = lazy(() =>
  import('./pages/BlogEditorPage.tsx').then((m) => ({ default: m.BlogEditorPage })),
);
const NotificationsPage = lazy(() =>
  import('./pages/NotificationsPage.tsx').then((m) => ({ default: m.NotificationsPage })),
);
const AccountSettingsPage = lazy(() =>
  import('./pages/AccountSettingsPage.tsx').then((m) => ({ default: m.AccountSettingsPage })),
);

function RouteFallback() {
  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10">
      <LoadingState variant="cards" label="Loading view..." />
    </div>
  );
}

export default function ClientApp() {
  return (
    <AppProviders>
      <Suspense fallback={<RouteFallback />}>
        <Routes>
          <Route path="/" element={<LandingPage />} />

          <Route element={<PublicLayout />}>
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/login" element={<LoginPage />} />
          </Route>

          <Route element={<WorkspaceLayout />}>
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/profile" element={<DeveloperProfilePage />} />
            <Route path="/developers/:uid" element={<DeveloperProfilePage />} />
            <Route path="/profile/edit" element={<EditProfilePage />} />
            <Route path="/portfolio" element={<ProjectPortfolioPage />} />
            <Route path="/projects/:id" element={<ProjectDetailPage />} />
            <Route path="/discover" element={<DeveloperDiscoveryPage />} />
            <Route path="/connections" element={<ConnectionsPage />} />
            <Route path="/blogs" element={<TechnicalBlogsPage />} />
            <Route path="/blogs/new" element={<BlogEditorPage />} />
            <Route path="/blogs/:id" element={<TechnicalBlogsPage />} />
            <Route path="/blogs/:id/edit" element={<BlogEditorPage />} />
            <Route path="/notifications" element={<NotificationsPage />} />
            <Route path="/settings" element={<AccountSettingsPage />} />
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>
    </AppProviders>
  );
}
