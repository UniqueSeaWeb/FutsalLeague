import { useState } from 'react';
import { Link, Navigate, Outlet, useLocation, useNavigate } from 'react-router';
import type { TournamentSummary } from '../../../shared/types';
import { api, errorMessage, setSession, useIsAdmin } from '../api';
import { useLoad, useTitle } from '../hooks';
import { Field, formatDate, Icon, LoadError, Loading, Notice, StatusTag, useAction } from '../ui';

/** 管理者画面の入口。未ログインならログイン画面へ送る */
export function AdminGate() {
  const isAdmin = useIsAdmin();
  const { pathname } = useLocation();
  return isAdmin ? <Outlet /> : <Navigate to="/admin/login" replace state={{ from: pathname }} />;
}

export function Login() {
  useTitle('管理者ログイン');
  const isAdmin = useIsAdmin();
  const state = useLocation().state as { from?: string } | null;
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  if (isAdmin) return <Navigate to={state?.from ?? '/admin'} replace />;

  return (
    <div className="page page-narrow stack">
      <h1>管理者ログイン</h1>
      <p>大会の作成や対戦表の変更には、管理者パスワードが必要です。得点入力やメンバー登録にはログインは要りません。</p>
      <form
        className="stack"
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          setBusy(true);
          setError('');
          try {
            setSession(await api('POST', '/admin/login', { password }));
          } catch (err) {
            setError(errorMessage(err));
            setBusy(false);
          }
        }}
      >
        {error && <Notice kind="error"><p>{error}</p></Notice>}
        <Field label="パスワード">
          {(p) => <input {...p} type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />}
        </Field>
        <button type="submit" className="btn btn-primary btn-wide" disabled={busy}>ログインする</button>
      </form>
    </div>
  );
}

export function AdminHome() {
  useTitle('大会の管理');
  const navigate = useNavigate();
  const { data, error, reload } = useLoad<TournamentSummary[]>('/tournaments');
  const { run, pending } = useAction();
  const logout = () => run(async () => {
    await api('POST', '/admin/logout');
    void navigate('/');
    setSession(null);
  }, 'ログアウトしました');

  return (
    <div className="page stack">
      <div className="section-head">
        <h1>大会の管理</h1>
        <button type="button" className="btn btn-quiet" disabled={pending} onClick={logout}><Icon name="logout" />ログアウト</button>
      </div>
      <p><Link className="btn btn-primary" to="/admin/new"><Icon name="plus" />新しい大会を作る</Link></p>
      {error && <LoadError message={error} onRetry={reload} />}
      {!data && !error && <Loading />}
      {data?.length === 0 && <p>大会はまだありません。最初の大会を作りましょう。</p>}
      <ul className="rows">
        {data?.map((t) => (
          <li key={t.id}>
            <Link className="row-link" to={`/admin/t/${t.id}`}>
              <span className="row-main"><strong>{t.name}</strong><span className="muted">{formatDate(t.heldOn)}、{t.entryCount}チーム</span></span>
              <StatusTag status={t.status} />
              <Icon name="next" />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
