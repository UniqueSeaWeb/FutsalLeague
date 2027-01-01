import {
  createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState,
  type ReactNode,
} from 'react';
import { dateText } from '../../shared/date';
import type { TournamentStatus } from '../../shared/types';
import { errorMessage } from './api';
import { splitPhrases } from './phrases';

// ---- アイコン（24×24 の線画） ----

const ICONS = {
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  trophy: 'M7 4h10v6a5 5 0 0 1-10 0zM7 6H3v1a4 4 0 0 0 4 4M17 6h4v1a4 4 0 0 1-4 4M12 15v3M8 21h8M10 18h4v3h-4z',
  users: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M15.5 4.3a3.5 3.5 0 0 1 0 6.4M17.5 14.4c2.4.8 4 2.9 4 5.6',
  plus: 'M12 5v14M5 12h14',
  close: 'M6 6l12 12M18 6L6 18',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  pencil: 'M4 20l1-4.5L16 4.5l3.5 3.5L8.5 19zM13.5 7l3.5 3.5',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
  back: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  lock: 'M5 11h14v9H5zM8 11V8a4 4 0 0 1 8 0v3',
  unlock: 'M5 11h14v9H5zM8 11V8a4 4 0 0 1 7.5-2',
  shuffle: 'M3 7h4l10 10h4M18 14l3 3-3 3M3 17h4l3-3M14 10l3-3h4M18 4l3 3-3 3',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3.5 2',
  alert: 'M12 4l9.5 16h-19zM12 10v4M12 17v.01',
  info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v5M12 8v.01',
  link: 'M10 14a4 4 0 0 0 5.7 0l3.5-3.5a4 4 0 0 0-5.7-5.7L12 6.3M14 10a4 4 0 0 0-5.7 0l-3.5 3.5a4 4 0 0 0 5.7 5.7L12 17.7',
  settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
  logout: 'M10 4H5v16h5M14 8l4 4-4 4M18 12H9',
} as const;
export type IconName = keyof typeof ICONS | 'ball';

/** 黒の正五角形と白の正六角形でできたボールを、五角形の正面から見た図 */
function Ball() {
  return (
    <svg className="icon icon-ball" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 5.8v3.1M17.9 10.1l-3 .9M15.6 17l-1.8-2.5M8.4 17l1.8-2.5M6.1 10.1l3 .9M9.1 4.9L6.1 7M14.9 4.9l3 2.1M19.7 12.6L18.6 16M13.8 19.5h-3.6M5.4 16l-1.1-3.4" />
      <path className="pentagon" d="M12 8.9L9.1 11l1.1 3.5h3.6l1.1-3.5zM9.1 4.9l2.9.9 2.9-.9-1.1-1.6h-3.6zM17.9 7v3.1l1.8 2.5 1.1-1.6-1.1-3.4zM18.6 16l-3 1-1.8 2.5 1.8.6 3-2.1zM10.2 19.5L8.4 17l-3-1v2l3 2.1zM4.3 12.6l1.8-2.5V7l-1.8.6L3.2 11z" />
    </svg>
  );
}

export function Icon({ name }: { name: IconName }) {
  if (name === 'ball') return <Ball />;
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d={ICONS[name]} />
    </svg>
  );
}

/** コートのセンターサークルをかたどったマーク */
export function Logo() {
  return (
    <svg className="logo" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
      <rect width="32" height="32" rx="8" />
      <path d="M16 0v32M16 9a7 7 0 1 0 0 14 7 7 0 0 0 0-14z" />
    </svg>
  );
}

/** フットサルコートのライン */
export function CourtLines() {
  return (
    <svg className="court-lines" viewBox="0 0 400 200" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <path vectorEffect="non-scaling-stroke" d="M200 0v200" />
      <circle vectorEffect="non-scaling-stroke" cx="200" cy="100" r="40" />
      <circle className="spot" cx="200" cy="100" r="4" />
      <g className="goal-area">
        <path vectorEffect="non-scaling-stroke" d="M0 40h12a60 60 0 0 1 48 48v24a60 60 0 0 1-48 48H0M400 40h-12a60 60 0 0 0-48 48v24a60 60 0 0 0 48 48h12" />
        <circle className="spot" cx="96" cy="100" r="3" />
        <circle className="spot" cx="304" cy="100" r="3" />
      </g>
    </svg>
  );
}

const STATUS_LABEL: Record<TournamentStatus, string> = { preparing: '準備中', active: '開催中', finished: '終了' };
export const StatusTag = ({ status }: { status: TournamentStatus }) => (
  <span className={`tag tag-${status}`}>{STATUS_LABEL[status]}</span>
);

/** チーム名・メンバー名。lines 行に収まらない分は「…」で省略する（全体は title と読み上げで分かる） */
export function Name({ text, lines = 1 }: { text: string; lines?: 1 | 2 }) {
  return <span className={lines === 1 ? 'name' : 'name-2'} title={text}>{text}</span>;
}

/** まとまりの途中で改行しない見出し */
export function Phrased({ text }: { text: string }) {
  return splitPhrases(text).map((p, i) => (p.trim() ? <span key={i} className="phrase">{p}</span> : ' '));
}

export function formatDate(value: string) {
  if (!value) return <span>開催日未定</span>;
  const [y, m, d] = value.split('-').map(Number) as [number, number, number];
  const day = '日月火水木金土'[new Date(y, m - 1, d).getDay()];
  return <time dateTime={value}>{`${y}年${m}月${d}日（${day}）`}</time>;
}

// ---- 読み込み・エラー表示 ----

export function Loading() {
  return <p className="loading" role="status"><Icon name="ball" />読み込んでいます</p>;
}

export function Notice({ kind = 'info', children }: { kind?: 'info' | 'warn' | 'error'; children: ReactNode }) {
  return (
    <div className={`notice notice-${kind}`} role={kind === 'error' ? 'alert' : undefined}>
      <Icon name={kind === 'info' ? 'info' : 'alert'} />
      <div>{children}</div>
    </div>
  );
}

export function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="stack">
      <Notice kind="error"><p>{message}</p></Notice>
      <button type="button" className="btn" onClick={onRetry}>もう一度読み込む</button>
    </div>
  );
}

// ---- 入力欄 ----

export function Field({ label, hint, children }: {
  label: string; hint?: string; children: (props: { id: string; 'aria-describedby'?: string }) => ReactNode;
}) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children({ id, ...(hint && { 'aria-describedby': `${id}-hint` }) })}
      {hint && <p className="hint" id={`${id}-hint`}>{hint}</p>}
    </div>
  );
}

/** 任意の日付。iOSの日付選択では空に戻せないことがあるため、クリアボタンを付ける。placeholderが使えないので、空なら今日の日付を薄く重ねる */
export function DateField({ label, hint, value, onChange }: {
  label: string; hint?: string; value: string; onChange: (value: string) => void;
}) {
  return (
    <Field label={label} {...(hint && { hint })}>
      {(p) => (
        <div className="date-row">
          <div className={value ? 'date-input' : 'date-input is-empty'}>
            <input {...p} type="date" value={value} onChange={(e) => onChange(e.target.value)} />
            {!value && <span aria-hidden="true">{dateText(new Date()).replaceAll('-', '/')}</span>}
          </div>
          <button type="button" className="btn" aria-label="日付をクリア" disabled={!value} onClick={() => onChange('')}>クリア</button>
        </div>
      )}
    </Field>
  );
}

// ---- ダイアログ ----

/** 表示したいときだけ描画する。Esc・戻る操作・閉じるボタンで onClose が呼ばれる */
export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    // 要素が消える前に閉じて、開いたボタンへフォーカスを戻す
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClose={(e) => { if (!e.currentTarget.open) onClose(); }}
    >
      <div className="dialog-head">
        <h1 id={titleId}><Name text={title} lines={2} /></h1>
        <button type="button" className="btn-icon" aria-label="閉じる" onClick={onClose}><Icon name="close" /></button>
      </div>
      {children}
    </dialog>
  );
}

// ---- 通知と確認 ----

interface ConfirmOptions { title: string; body: ReactNode; action: string; danger?: boolean }
interface Feedback {
  toast: (message: string, kind?: 'ok' | 'error') => void;
  confirm: (options: ConfirmOptions) => Promise<boolean>;
}
const FeedbackContext = createContext<Feedback | null>(null);
export const useFeedback = () => useContext(FeedbackContext)!;

/** ダイアログより手前に出すため popover として表示する（読み上げは role="status" の要素が担う） */
function Toast({ message, kind }: { message: string; kind: 'ok' | 'error' }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => { ref.current?.showPopover?.(); }, []);
  return (
    <p ref={ref} popover="manual" aria-hidden="true" className={`toast toast-${kind}`}>
      <Icon name={kind === 'ok' ? 'check' : 'alert'} />{message}
    </p>
  );
}

export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<{ message: string; kind: 'ok' | 'error'; key: number } | null>(null);
  const [asking, setAsking] = useState<(ConfirmOptions & { resolve: (ok: boolean) => void }) | null>(null);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), toast.kind === 'error' ? 8000 : 3000);
    return () => clearTimeout(timer);
  }, [toast]);

  const value = useMemo<Feedback>(() => ({
    toast: (message, kind = 'ok') => setToast({ message, kind, key: Date.now() }),
    confirm: (options) => new Promise((resolve) => setAsking({ ...options, resolve })),
  }), []);
  const answer = (ok: boolean) => { asking?.resolve(ok); setAsking(null); };

  return (
    <FeedbackContext value={value}>
      {children}
      <p className="sr-only" role="status">{toast?.message}</p>
      {toast && <Toast key={toast.key} message={toast.message} kind={toast.kind} />}
      {asking && (
        <Dialog title={asking.title} onClose={() => answer(false)}>
          <div className="dialog-body">{asking.body}</div>
          <div className="actions">
            <button type="button" className="btn" autoFocus onClick={() => answer(false)}>やめる</button>
            <button type="button" className={asking.danger ? 'btn btn-danger' : 'btn btn-primary'} onClick={() => answer(true)}>
              {asking.action}
            </button>
          </div>
        </Dialog>
      )}
    </FeedbackContext>
  );
}

/** 更新処理の共通化。実行中は二重送信を防ぎ、結果を通知する */
export function useAction() {
  const { toast } = useFeedback();
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const run = useCallback(async (action: () => Promise<unknown>, success?: string): Promise<boolean> => {
    if (busy.current) return false;
    busy.current = true;
    setPending(true);
    try {
      await action();
      if (success) toast(success);
      return true;
    } catch (e) {
      toast(errorMessage(e), 'error');
      return false;
    } finally {
      busy.current = false;
      setPending(false);
    }
  }, [toast]);
  return { run, pending };
}
