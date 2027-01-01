import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { api, errorMessage, setSession, useIsAdmin } from '../api';
import { useTitle } from '../hooks';
import { Dialog, Field, Icon, Notice, useAction, useFeedback } from '../ui';

/** ログインすると、いま開いている画面に管理者の機能が加わる（URLは変わらない） */
function LoginForm({ onDone }: { onDone?: () => void }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { toast } = useFeedback();
  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        setBusy(true);
        setError('');
        try {
          const session = await api<{ token: string; expiresAt: number }>('POST', '/admin/login', { password });
          onDone?.();
          toast('管理者としてログインしました');
          setSession(session);
        } catch (err) {
          setError(errorMessage(err));
          setBusy(false);
        }
      }}
    >
      <p>大会の作成や対戦表の変更には、管理者パスワードが必要です。得点入力やメンバー登録は、ログインなしで使えます。</p>
      {error && <Notice kind="error"><p>{error}</p></Notice>}
      <Field label="パスワード">
        {(p) => <input {...p} type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />}
      </Field>
      <button type="submit" className="btn btn-primary btn-wide" disabled={busy}>ログインする</button>
    </form>
  );
}

/** ヘッダーのログイン・ログアウト */
export function AccountButton() {
  const isAdmin = useIsAdmin();
  const [open, setOpen] = useState(false);
  const { run, pending } = useAction();
  if (isAdmin) {
    return (
      <button
        type="button" className="account" disabled={pending}
        onClick={() => run(async () => { await api('POST', '/admin/logout'); setSession(null); }, 'ログアウトしました', 'info')}
      >
        <Icon name="logout" />ログアウト
      </button>
    );
  }
  return (
    <>
      <button type="button" className="account" onClick={() => setOpen(true)}><Icon name="lock" />管理者</button>
      {open && (
        <Dialog title="管理者ログイン" onClose={() => setOpen(false)}>
          <div className="dialog-body"><LoginForm onDone={() => setOpen(false)} /></div>
        </Dialog>
      )}
    </>
  );
}

/** 管理者だけの画面。未ログインなら、その場でログインを求める */
export function AdminOnly({ children }: { children: ReactNode }) {
  return useIsAdmin() ? children : <LoginRequired />;
}

function LoginRequired() {
  useTitle('管理者ログイン');
  return (
    <div className="page page-narrow stack">
      <h1>管理者ログイン</h1>
      <div className="card"><LoginForm /></div>
      <p><Link className="back" to="/"><Icon name="back" />大会一覧へ戻る</Link></p>
    </div>
  );
}
