import { lazy, Suspense, useEffect, useState, type MouseEvent } from 'react';
import { flushSync } from 'react-dom';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import Header from './components/Header';
import NewListingModal from './components/NewListingModal';
import SidebarRail from './components/SidebarRail';
import { AuthProvider } from './context/AuthContext';
import AuthPage from './pages/AuthPage';
import OverviewPage from './pages/OverviewPage';

const AdminPage = lazy(() => import('./pages/AdminPage'));
const AiScreeningPage = lazy(() => import('./pages/AiScreeningPage'));
const CollectorTasksPage = lazy(() => import('./pages/CollectorTasksPage'));
const ImpactPage = lazy(() => import('./pages/ImpactPage'));
const ListingFormPage = lazy(() => import('./pages/ListingFormPage'));
const MarketplacePage = lazy(() => import('./pages/MarketplacePage'));
const MatchingResultsPage = lazy(() => import('./pages/MatchingResultsPage'));
const MaterialDetailPage = lazy(() => import('./pages/MaterialDetailPage'));
const MyListingsPage = lazy(() => import('./pages/MyListingsPage'));
const OffersPage = lazy(() => import('./pages/OffersPage'));
const OnboardingPage = lazy(() => import('./pages/OnboardingPage'));
const RequirementsPage = lazy(() => import('./pages/RequirementsPage'));
const RoleDashboardPage = lazy(() => import('./pages/RoleDashboardPage'));
const TraceabilityPage = lazy(() => import('./pages/TraceabilityPage'));
const TransactionsPage = lazy(() => import('./pages/TransactionsPage'));
const VerificationPage = lazy(() => import('./pages/VerificationPage'));

const ROUTE_HEADERS: { match: (path: string) => boolean; title: string; subtitle: string }[] = [
  {
    match: (p) => p === '/',
    title: 'Scrap-to-Industry Bridge',
    subtitle: 'Turn Industrial Waste Into Reusable Value · Generator → Verifier → Buyer & Collector',
  },
  {
    match: (p) => p.startsWith('/login'),
    title: 'Account Sign In & Registration',
    subtitle: 'Role-enforced access for Generator, Manufacturer/Buyer, Collector, and Admin/Verifier',
  },
  {
    match: (p) => p.startsWith('/onboarding'),
    title: 'Organization Onboarding',
    subtitle: 'Link your industrial facility, cluster location, and compliance registration',
  },
  {
    match: (p) => p.startsWith('/dashboard'),
    title: 'Role Workspace Dashboard',
    subtitle: 'Dedicated operational queue, active materials, and workflow shortcuts for your role',
  },
  {
    match: (p) => p.startsWith('/listings/new'),
    title: 'Waste Listing Form',
    subtitle: 'Create structured industrial by-product listings with evidence photos and handling notes',
  },
  {
    match: (p) => p.startsWith('/listings/mine'),
    title: 'My Industrial Listings',
    subtitle: 'Manage drafts, edit specifications, and track verification status',
  },
  {
    match: (p) => p.startsWith('/marketplace'),
    title: 'Verified Industrial Marketplace',
    subtitle: 'Browse human-verified industrial by-products cleared for manufacturing reuse',
  },
  {
    match: (p) => p.startsWith('/materials/'),
    title: 'Material Specification Sheet',
    subtitle: 'Verified specs, AI advisory screening, detail requests, and buyer offer submission',
  },
  {
    match: (p) => p.startsWith('/ai-screening'),
    title: 'AI Material Screening (Advisory)',
    subtitle: 'Gemini Vision multimodal inspection with manual classification fallback',
  },
  {
    match: (p) => p.startsWith('/verification'),
    title: 'Quality Verifier Queue',
    subtitle: 'Inspect AI advisory triage, confirm grade & purity, and release verified listings',
  },
  {
    match: (p) => p.startsWith('/requirements'),
    title: 'Buyer Material Requirements',
    subtitle: 'Define feedstock specs, quantity ranges, distance bands, and hazard exclusions',
  },
  {
    match: (p) => p.startsWith('/matching'),
    title: 'Explainable Matching Results',
    subtitle: 'Weighted scoring: 35% Category · 25% Specs · 15% Quantity · 15% Distance · 10% Availability',
  },
  {
    match: (p) => p.startsWith('/offers'),
    title: 'Buyer Offers & Responses',
    subtitle: 'Submit commercial offers and manage Generator accept/reject/change requests',
  },
  {
    match: (p) => p.startsWith('/transactions'),
    title: 'Transaction & Reuse Tracking',
    subtitle: 'Confirm buyer receipts, flag quantity discrepancies, and submit reuse evidence',
  },
  {
    match: (p) => p.startsWith('/collector'),
    title: 'Collector & Recovery Tasks',
    subtitle: 'Accept pickup assignments, upload weighment evidence, and confirm handover',
  },
  {
    match: (p) => p.startsWith('/traceability'),
    title: 'Chain-of-Custody Timeline',
    subtitle: 'Append-only audit record from listing creation to verified reuse',
  },
  {
    match: (p) => p.startsWith('/impact'),
    title: 'Environmental Impact Dashboard',
    subtitle: 'Mass-balance tracking separating Estimated Diversion from Verified Reuse',
  },
  {
    match: (p) => p.startsWith('/admin'),
    title: 'Admin & Compliance Panel',
    subtitle: 'Verify reuse evidence, resolve quantity disputes, and oversee ecosystem organizations',
  },
];

function WorkspaceShell() {
  const location = useLocation();
  const [isDark, setIsDark] = useState(() => document.documentElement.classList.contains('dark'));
  const [counterKey, setCounterKey] = useState(0);
  const [isModalOpen, setIsModalOpen] = useState(false);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
  }, [isDark]);

  const handleToggleTheme = (event: MouseEvent<HTMLButtonElement>) => {
    const nextDark = !isDark;
    const applyTheme = () => {
      flushSync(() => {
        setIsDark(nextDark);
        setCounterKey((prev) => prev + 1);
      });
      document.documentElement.classList.toggle('dark', nextDark);
    };

    const docWithTransition = document as Document & {
      startViewTransition?: (cb: () => void) => { ready: Promise<void> };
    };

    if (!docWithTransition.startViewTransition) {
      applyTheme();
      return;
    }

    const x = event.clientX;
    const y = event.clientY;
    const radius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y)
    );

    const transition = docWithTransition.startViewTransition(applyTheme);
    transition.ready.then(() => {
      document.documentElement.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
        {
          duration: 500,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          pseudoElement: '::view-transition-new(root)',
        }
      );
    });
  };

  const headerMeta =
    ROUTE_HEADERS.find((r) => r.match(location.pathname)) || ROUTE_HEADERS[0];

  return (
    <div className="flex min-h-screen w-full">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>
      <div className="scrap-bg-layer" aria-hidden="true" />
      <div className="scrap-bg-scrim" aria-hidden="true" />

      <SidebarRail onOpenModal={() => setIsModalOpen(true)} />

      <div className="flex-1 flex flex-col min-w-0">
        <Header
          title={headerMeta.title}
          subtitle={headerMeta.subtitle}
          isDark={isDark}
          onToggleTheme={handleToggleTheme}
          onOpenModal={() => setIsModalOpen(true)}
        />

        <div id="main-content" tabIndex={-1} className="focus:outline-none">
          <Suspense
            fallback={
              <main className="px-6 md:px-8 pb-10">
                <div role="status" aria-live="polite" className="surface-card p-6 text-xs" style={{ color: 'var(--text-secondary)' }}>
                  Loading workspace view...
                </div>
              </main>
            }
          >
            <Routes>
              <Route path="/" element={<OverviewPage counterKey={counterKey} />} />
              <Route path="/login" element={<AuthPage />} />
              <Route path="/onboarding" element={<OnboardingPage />} />
              <Route path="/dashboard" element={<RoleDashboardPage />} />
              <Route path="/listings/new" element={<ListingFormPage />} />
              <Route path="/listings/mine" element={<MyListingsPage />} />
              <Route path="/marketplace" element={<MarketplacePage />} />
              <Route path="/materials/:id" element={<MaterialDetailPage />} />
              <Route path="/ai-screening" element={<AiScreeningPage />} />
              <Route path="/verification" element={<VerificationPage />} />
              <Route path="/requirements" element={<RequirementsPage />} />
              <Route path="/matching" element={<MatchingResultsPage />} />
              <Route path="/offers" element={<OffersPage />} />
              <Route path="/transactions" element={<TransactionsPage />} />
              <Route path="/collector" element={<CollectorTasksPage />} />
              <Route path="/traceability" element={<TraceabilityPage />} />
              <Route path="/impact" element={<ImpactPage />} />
              <Route path="/admin" element={<AdminPage />} />
            </Routes>
          </Suspense>
        </div>
      </div>

      <NewListingModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onCreated={() => setCounterKey((prev) => prev + 1)}
      />
    </div>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <WorkspaceShell />
      </BrowserRouter>
    </AuthProvider>
  );
}
