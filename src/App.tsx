import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useApp } from './store/app';
import { Landing } from './pages/Landing';
import { AuthPage } from './pages/Auth';
import { Dashboard } from './pages/Dashboard';
import { EditorPage, SharePage, ViewPage } from './pages/DesignPages';
import { PresenterView } from './pages/Present';
import { Toasts, Spinner } from './ui/ui';

function Home() {
  const user = useApp((s) => s.user);
  useEffect(() => { document.title = 'Presentationer — design & animate for free'; }, []);
  return user ? <Dashboard /> : <Landing />;
}

function RequireUser({ children }: { children: React.ReactNode }) {
  const user = useApp((s) => s.user);
  const loc = useLocation();
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(loc.pathname)}`} replace />;
  return <>{children}</>;
}

export function App() {
  const ready = useApp((s) => s.ready);
  useEffect(() => { useApp.getState().refreshUser(); }, []);
  if (!ready) return <div className="center-fill"><Spinner size={28} /></div>;
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/login" element={<AuthPage mode="login" />} />
        <Route path="/signup" element={<AuthPage mode="signup" />} />
        <Route path="/design/:id" element={<RequireUser><EditorPage /></RequireUser>} />
        <Route path="/view/:id" element={<ViewPage />} />
        <Route path="/s/:token" element={<SharePage />} />
        <Route path="/embed/:token" element={<SharePage embed />} />
        <Route path="/presenter" element={<PresenterView />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <Toasts />
    </BrowserRouter>
  );
}
