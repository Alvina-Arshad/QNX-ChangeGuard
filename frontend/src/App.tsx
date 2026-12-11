import { Compass } from "lucide-react";
import { lazy, Suspense, type ReactNode } from "react";
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { ONBOARDED_KEY, Shell } from "./components/Shell";
import { EmptyState, Skeleton } from "./components/ui";
import { WorkspaceProvider } from "./state/workspace";
import { ThemeProvider } from "./theme/theme";

const Welcome = lazy(() => import("./pages/Welcome"));
const Overview = lazy(() => import("./pages/Overview"));
const Review = lazy(() => import("./pages/Review"));
const Architecture = lazy(() => import("./pages/Architecture"));
const Simulator = lazy(() => import("./pages/Simulator"));
const Validation = lazy(() => import("./pages/Validation"));
const Assistant = lazy(() => import("./pages/Assistant"));
const Quality = lazy(() => import("./pages/Quality"));

/** Screen names before the redesign: keep old links and bookmarks working. */
const LEGACY: [string, string][] = [
  ["/configuration", "/review"], ["/dependencies", "/architecture"], ["/what-if", "/simulator"],
  ["/evidence", "/validation"], ["/uncertainty", "/validation?tab=uncertainty"], ["/test-lab", "/quality"],
  ["/ci", "/quality?tab=gates"],
];

function PageFallback() {
  return (
    <div className="space-y-4" role="status" aria-label="Loading">
      <Skeleton className="h-10 w-72" />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28" />)}</div>
      <Skeleton className="h-72" />
    </div>
  );
}

/** First visit goes to the welcome screen; it can be revisited from the command palette. */
function FirstUse({ children }: { children: ReactNode }) {
  return localStorage.getItem(ONBOARDED_KEY) ? <>{children}</> : <Navigate to="/welcome" replace />;
}

export function AppRoutes() {
  const loc = useLocation();
  return (
    <ErrorBoundary resetKey={loc.pathname}>
      <Suspense fallback={<PageFallback />}>
        <Routes>
          <Route path="/welcome" element={<Welcome />} />
          <Route path="/" element={<FirstUse><Overview /></FirstUse>} />
          <Route path="/review" element={<Review />} />
          <Route path="/architecture" element={<Architecture />} />
          <Route path="/simulator" element={<Simulator />} />
          <Route path="/validation" element={<Validation />} />
          <Route path="/assistant" element={<Assistant />} />
          <Route path="/quality" element={<Quality />} />
          {LEGACY.map(([from, to]) => <Route key={from} path={from} element={<Navigate to={to} replace />} />)}
          <Route path="*" element={
            <EmptyState icon={<Compass className="size-6" />} title="Page not found">
              <Link to="/" className="text-accent hover:underline">Back to the overview</Link>
            </EmptyState>
          } />
        </Routes>
      </Suspense>
    </ErrorBoundary>
  );
}

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider>
      <WorkspaceProvider>{children}</WorkspaceProvider>
    </ThemeProvider>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AppProviders>
        <Shell><AppRoutes /></Shell>
      </AppProviders>
    </BrowserRouter>
  );
}
