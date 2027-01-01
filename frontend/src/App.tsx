import { useEffect, useRef } from 'react';
import { HashRouter, Link, Outlet, Route, Routes, useLocation } from 'react-router';
import { useIsAdmin } from './api';
import { useTitle } from './hooks';
import { AdminHome, AdminGate, Login } from './pages/AdminHome';
import { AdminNew } from './pages/AdminNew';
import { AdminOverview, AdminTeams, AdminTournament } from './pages/AdminTournament';
import { AdminSchedule } from './pages/AdminSchedule';
import { Home } from './pages/Home';
import { MatchPage } from './pages/MatchPage';
import { RankingPage, ScorersPage } from './pages/Ranking';
import { TeamPage, TeamsPage } from './pages/Teams';
import { MatchesPage, TournamentLayout } from './pages/Tournament';
import { FeedbackProvider, Icon } from './ui';

function Shell() {
  const isAdmin = useIsAdmin();
  const { pathname } = useLocation();
  const main = useRef<HTMLElement>(null);
  const first = useRef(true);

  // 画面が変わったら先頭へ戻し、読み上げ位置も本文へ移す
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    window.scrollTo(0, 0);
    main.current?.focus({ preventScroll: true });
  }, [pathname]);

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
        <Link to="/" className="brand">本社部フットサルリーグ</Link>
        <Link to="/admin" className="header-link">
          <Icon name={isAdmin ? 'settings' : 'lock'} />{isAdmin ? '管理' : '管理者'}
        </Link>
      </header>
      <main id="main" ref={main} tabIndex={-1}><Outlet /></main>
    </>
  );
}

function NotFound() {
  useTitle('ページが見つかりません');
  return (
    <div className="page stack">
      <h1>ページが見つかりません</h1>
      <p>URLが変わったか、削除された可能性があります。</p>
      <p><Link to="/">大会一覧へ戻る</Link></p>
    </div>
  );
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
            </Route>
            <Route path="admin/login" element={<Login />} />
            <Route path="admin" element={<AdminGate />}>
              <Route index element={<AdminHome />} />
              <Route path="new" element={<AdminNew />} />
              <Route path="t/:id" element={<AdminTournament />}>
                <Route index element={<AdminOverview />} />
                <Route path="teams" element={<AdminTeams />} />
                <Route path="schedule" element={<AdminSchedule />} />
              </Route>
            </Route>
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </HashRouter>
    </FeedbackProvider>
  );
}
