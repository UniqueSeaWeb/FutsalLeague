import { useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import type { TournamentStatus } from '../../../shared/types';
import { api } from '../api';
import { useTitle } from '../hooks';
import { DateField, Dialog, Field, Icon, Notice, useAction, useFeedback } from '../ui';
import { pickedTeams, TeamPicker, type Picked } from './AdminNew';
import { useTournamentContext } from './context';

const STEPS: { status: TournamentStatus; label: string; note: string }[] = [
  { status: 'preparing', label: '準備中', note: '参加者はメンバー登録だけできます。' },
  { status: 'active', label: '開催中', note: '参加者は得点入力とメンバー登録ができます。' },
  { status: 'finished', label: '終了', note: '参加者は見るだけになります。記録の訂正は管理者だけができます。' },
];

export function AdminOverview() {
  const { detail, refresh } = useTournamentContext();
  const { tournament, matches } = detail;
  useTitle(`管理 - ${tournament.name}`);
  const navigate = useNavigate();
  const { run, pending } = useAction();
  const { confirm, toast } = useFeedback();
  const [name, setName] = useState(tournament.name);
  const [heldOn, setHeldOn] = useState(tournament.heldOn);
  const unfinished = matches.filter((m) => !m.finished).length;
  const url = new URL('.', location.href).href; // トップページ

  const changeStatus = async (status: TournamentStatus) => {
    const step = STEPS.find((s) => s.status === status)!;
    const ok = await confirm({
      title: `「${step.label}」に変更しますか`,
      body: (
        <>
          <p>{step.note}</p>
          {status === 'finished' && unfinished > 0 && (
            <Notice kind="warn"><p>結果が確定していない試合が{unfinished}試合あります。これらは順位に含まれません。</p></Notice>
          )}
        </>
      ),
      action: status === 'finished' ? '大会を終了する' : '変更する',
    });
    if (ok) {
      await run(async () => { await api('PATCH', `/admin/tournaments/${tournament.id}`, { status }, { retry: true }); await refresh(); },
        `「${step.label}」に変更しました`);
    }
  };
  const remove = async () => {
    const ok = await confirm({
      title: '大会を削除しますか',
      body: <p>「{tournament.name}」の対戦表、得点、メンバーがすべて消えます。元に戻せません。</p>,
      action: '大会を削除する', danger: true,
    });
    if (ok) await run(async () => { await api('DELETE', `/admin/tournaments/${tournament.id}`); void navigate('/', { replace: true }); }, '大会を削除しました', 'info');
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); toast('URLをコピーしました'); }
    catch { toast('コピーできませんでした。表示されているURLを選択してコピーしてください。', 'warn'); }
  };

  return (
    <>
      <h1>大会の管理</h1>
      <ol className="steps card">
        {STEPS.map((s, i) => {
          const current = s.status === tournament.status;
          return (
            <li key={s.status} className={current ? 'is-current' : ''} aria-current={current ? 'step' : undefined}>
              <div className="row-main"><strong>{s.label}</strong><span className="muted">{s.note}</span></div>
              {current
                ? <span className="current-label"><Icon name="check" />現在</span>
                : <button type="button" className={STEPS[i - 1]?.status === tournament.status ? 'btn btn-primary' : 'btn btn-text'} disabled={pending} onClick={() => changeStatus(s.status)}>{s.label}にする</button>}
            </li>
          );
        })}
      </ol>

      <section className="stack-tight card" aria-labelledby="share">
        <h2 id="share">URLを知らせる</h2>
        <p>トップページのURLです。どの大会でも、管理者も参加者も同じURLを使います。参加者はログインなしで、対戦表の確認や得点入力ができます。</p>
        <p className="url">{url}</p>
        <p><button type="button" className="btn" onClick={copy}><Icon name="link" />URLをコピーする</button></p>
      </section>

      <section className="stack-tight card" aria-labelledby="info">
        <h2 id="info">大会の情報</h2>
        <form className="form-grid" onSubmit={(e) => {
          e.preventDefault();
          void run(async () => { await api('PATCH', `/admin/tournaments/${tournament.id}`, { name, heldOn }, { retry: true }); await refresh(); }, '変更を保存しました');
        }}>
          <Field label="大会名">{(p) => <input {...p} type="text" required maxLength={50} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />}</Field>
          <DateField label="開催日（任意）" value={heldOn} onChange={setHeldOn} />
          <button type="submit" className="btn" disabled={pending || (name === tournament.name && heldOn === tournament.heldOn)}>変更を保存する</button>
        </form>
      </section>

      <CourtNames />

      <section className="stack-tight card" aria-labelledby="delete">
        <h2 id="delete">大会の削除</h2>
        <p><button type="button" className="btn btn-danger" disabled={pending} onClick={remove}><Icon name="trash" />この大会を削除する</button></p>
      </section>
    </>
  );
}

const COURT_EXAMPLES = ['例：クラブハウス側', '例：真ん中', '例：クラブハウス逆側'];

function CourtNames() {
  const { detail, refresh } = useTournamentContext();
  const { tournament, matches } = detail;
  const { run, pending } = useAction();
  const count = Math.max(tournament.courts, ...matches.map((m) => m.court));
  // コート数を減らしても、使わなくなったコートの名前は残しておく
  const [names, setNames] = useState(() => Array.from({ length: Math.max(count, tournament.courtNames.length) }, (_, i) => tournament.courtNames[i] ?? ''));
  const form = useRef<HTMLFormElement>(null);
  const trimmed = names.map((n) => n.trim());
  const duplicate = trimmed.findIndex((n, i) => n && trimmed.indexOf(n) !== i);
  const changed = trimmed.some((n, i) => n !== (tournament.courtNames[i] ?? ''));

  return (
    <section className="stack-tight card" aria-labelledby="courts">
      <h2 id="courts">コート名</h2>
      <p className="muted small">対戦表などに表示します。空欄のコートは「コート1」のように番号で表示します。</p>
      <form ref={form} className="form-grid form-grid-courts" onSubmit={(e) => {
        e.preventDefault();
        if (duplicate >= 0) { form.current?.querySelectorAll('input')[duplicate]?.focus(); return; }
        void run(async () => { await api('PATCH', `/admin/tournaments/${tournament.id}`, { courtNames: trimmed }, { retry: true }); await refresh(); }, 'コート名を保存しました');
      }}>
        {names.slice(0, count).map((name, i) => (
          <Field key={i} label={`コート${i + 1}`} {...(duplicate === i && { error: 'ほかのコートと同じ名前です。' })}>
            {(p) => <input {...p} type="text" maxLength={12} autoComplete="off" placeholder={COURT_EXAMPLES[i]} value={name} onChange={(e) => setNames(names.map((n, j) => (j === i ? e.target.value : n)))} />}
          </Field>
        ))}
        <button type="submit" className="btn" disabled={pending || !changed}>コート名を保存する</button>
      </form>
    </section>
  );
}

export function AddTeamsDialog({ onClose }: { onClose: () => void }) {
  const { detail, refresh } = useTournamentContext();
  const [picked, setPicked] = useState<Picked>({ teams: [], typed: '' });
  const [error, setError] = useState('');
  const names = pickedTeams(picked);
  const exclude = detail.entries.map((e) => e.name);
  const body = useRef<HTMLDivElement>(null);
  const { run, pending } = useAction();
  const add = async () => {
    const taken = names.find((n) => exclude.includes(n));
    if (names.length === 0 || taken) {
      setError(taken ? `「${taken}」はすでに入っています。別の名前を入力してください。` : '追加するチームを選ぶか、名前を入力してください。');
      body.current?.querySelector<HTMLInputElement>('input[type=text]')?.focus();
      return;
    }
    const ok = await run(async () => {
      await api('POST', `/admin/tournaments/${detail.tournament.id}/entries`, { names });
      await refresh();
    }, `${names.length}チームを追加しました`);
    if (ok) onClose();
  };
  return (
    <Dialog title="チームを追加" onClose={onClose}>
      <div ref={body} className="dialog-body"><TeamPicker value={picked} onChange={setPicked} exclude={exclude} error={error} onError={setError} /></div>
      <div className="actions">
        <button type="button" className="btn" onClick={onClose}>やめる</button>
        <button type="button" className="btn btn-primary" disabled={pending} onClick={add}>
          {names.length ? `${names.length}チームを追加する` : '追加する'}
        </button>
      </div>
    </Dialog>
  );
}
