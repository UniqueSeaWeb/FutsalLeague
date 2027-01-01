import { useRef, useState, type ReactNode } from 'react';
import { api, errorMessage, setSession, useIsAdmin } from '../api';
import { useTitle } from '../hooks';
import { BackLink, Dialog, Field, Icon, useAction, useFeedback } from '../ui';

/** ログインすると、いま開いている画面に管理者の機能が加わる（URLは変わらない） */
function LoginForm({ onDone }: { onDone?: () => void }) {
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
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
          input.current?.focus();
        }
      }}
    >
      <p>大会の作成や対戦表の変更には、管理者パスワードが必要です。得点入力やメンバー登録は、ログインなしで使えます。</p>
      <Field label="パスワード" error={error}>
        {(p) => (
          <div className="password">
            <input {...p} ref={input} type={visible ? 'text' : 'password'} required autoComplete="current-password" autoCapitalize="none" spellCheck={false} value={password} onChange={(e) => { setPassword(e.target.value); setError(''); }} />
            <button type="button" className="btn-icon" aria-label="パスワードを表示" aria-pressed={visible} onClick={() => setVisible(!visible)}><Icon name="eye" /></button>
          </div>
        )}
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
      <BackLink to="/">大会一覧へ戻る</BackLink>
    </div>
  );
}
