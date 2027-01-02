import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { HashRouter, Link, Navigate, Outlet, Route, Routes, useLocation, useParams } from 'react-router';
import { useTitle } from './hooks';
import { AdminNew } from './pages/AdminNew';
import { AdminOverview } from './pages/AdminOverview';
import { Home } from './pages/Home';
import { AccountButton, AdminOnly } from './pages/Login';
import { MatchPage } from './pages/MatchPage';
import { RankingPage, ScorersPage } from './pages/Ranking';
import { TeamPage, TeamsPage } from './pages/Teams';
import { MatchesPage, TournamentLayout } from './pages/Tournament';
import { FeedbackProvider, Icon, Logo } from './ui';

function Shell() {
  const { pathname, state } = useLocation();
  const main = useRef<HTMLElement>(null);
  const first = useRef(true);
  const path = useRef(pathname);
  const [slot, setSlot] = useState<HTMLElement | null>(null); // 大会の画面が、更新ボタンを置く場所
  const positions = useRef(new Map<string, number>());

  useEffect(() => {
    const save = () => positions.current.set(path.current, window.scrollY);
    window.addEventListener('scroll', save, { passive: true });
    return () => window.removeEventListener('scroll', save);
  }, []);

  // 画面が変わったら先頭へ戻し、読み上げ位置も本文へ移す。「〜へ戻る」のリンクだけは、前に見ていた位置へ戻す
  useLayoutEffect(() => {
    if (first.current) { first.current = false; return; }
    path.current = pathname;
    window.scrollTo(0, (state as { restore?: boolean } | null)?.restore ? positions.current.get(pathname) ?? 0 : 0);
    main.current?.focus({ preventScroll: true });
  }, [pathname, state]);

  return (
    <>
      <a
        className="skip-link"
        href="#main"
        onClick={(e) => { e.preventDefault(); main.current?.focus(); }}
      >
        本文へ移動
      </a>
      <header className="site-header">
        <div className="site-header-inner">
          <Link to="/" className="brand">
            {pathname === '/' ? <><Logo />本社部フットサルリーグ</> : <><Icon name="back" /><Logo />トップへ戻る</>}
          </Link>
          <div className="header-actions"><div ref={setSlot} /><AccountButton /></div>
        </div>
      </header>
      <main id="main" ref={main} tabIndex={-1}><Outlet context={slot} /></main>
    </>
  );
}

function NotFound() {
  useTitle('ページが見つかりません');
  return (
    <div className="page stack">
      <h1>ページが見つかりません</h1>
      <p>URLが変わったか、削除された可能性があります。</p>
      <p><Link className="btn btn-text" to="/">トップへ戻る</Link></p>
    </div>
  );
}

/** 以前の管理者用URLから、共通のURLへ移す */
function OldAdminUrl() {
  const { id, '*': page } = useParams();
  const next = page === 'teams' ? '/teams' : page === 'schedule' ? '' : '/manage';
  return <Navigate to={`/t/${id}${next}`} replace />;
}

export function App() {
  return (
    <FeedbackProvider>
      <HashRouter>
        <Routes>
          <Route element={<Shell />}>
            <Route index element={<Home />} />
            <Route path="t/:id" element={<TournamentLayout />}>
              <Route index element={<MatchesPage />} />
              <Route path="ranking" element={<RankingPage />} />
              <Route path="scorers" element={<ScorersPage />} />
              <Route path="teams" element={<TeamsPage />} />
              <Route path="teams/:entryId" element={<TeamPage />} />
              <Route path="matches/:matchId" element={<MatchPage />} />
              <Route path="manage" element={<AdminOnly><AdminOverview /></AdminOnly>} />
            </Route>
            <Route path="new" element={<AdminOnly><AdminNew /></AdminOnly>} />
            <Route path="admin/new" element={<Navigate to="/new" replace />} />
            <Route path="admin/t/:id/*" element={<OldAdminUrl />} />
            <Route path="admin/*" element={<Navigate to="/" replace />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </HashRouter>
    </FeedbackProvider>
  );
}
