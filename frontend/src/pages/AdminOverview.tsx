import { useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import type { CourtInput } from '../../../shared/types';
import { api } from '../api';
import { useTitle } from '../hooks';
import { DateField, Dialog, Field, Icon, useAction, useFeedback } from '../ui';
import { pickedTeams, TeamPicker, type Picked } from './AdminNew';
import { useTournamentContext } from './context';
import { CourtFields, duplicateCourt } from './Courts';
import { STEPS, useChangeStatus } from './FinishPrompt';

export function AdminOverview() {
  const { detail, refresh } = useTournamentContext();
  const { tournament } = detail;
  useTitle(`管理 - ${tournament.name}`);
  const navigate = useNavigate();
  const { run, pending } = useAction();
  const status = useChangeStatus();
  const { confirm, toast } = useFeedback();
  const [name, setName] = useState(tournament.name);
  const [heldOn, setHeldOn] = useState(tournament.heldOn);
  const url = new URL('.', location.href).href; // トップページ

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
                : <button type="button" className={STEPS[i - 1]?.status === tournament.status ? 'btn btn-primary' : 'btn btn-text'} disabled={status.pending} onClick={() => status.change(s.status)}>{s.label}にする</button>}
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

      {/* 保存したあとやほかの人が変えたときは、最新のコートで入力を作り直す */}
      <CourtSettings key={tournament.courtNames.join('\n')} />

      <section className="stack-tight card" aria-labelledby="delete">
        <h2 id="delete">大会の削除</h2>
        <p><button type="button" className="btn btn-danger" disabled={pending} onClick={remove}><Icon name="trash" />この大会を削除する</button></p>
      </section>
    </>
  );
}

function CourtSettings() {
  const { detail: { tournament, matches }, refresh } = useTournamentContext();
  const { run, pending } = useAction();
  const { toast } = useFeedback();
  const saved = tournament.courtNames;
  const [courts, setCourts] = useState<CourtInput[]>(() => saved.map((name) => ({ name, from: name })));
  const form = useRef<HTMLFormElement>(null);
  const changed = courts.length !== saved.length || courts.some((c, i) => c.name.trim() !== saved[i]);

  return (
    <section className="stack-tight card" aria-labelledby="courts">
      <div className="section-head">
        <h2 id="courts">コート</h2>
        <p className="muted"><span className="num">{courts.length}</span>面</p>
      </div>
      <form ref={form} className="stack-tight" onSubmit={(e) => {
        e.preventDefault();
        const duplicate = duplicateCourt(courts);
        if (duplicate >= 0) { form.current?.querySelectorAll('input')[duplicate]?.focus(); return; }
        void run(async () => { await api('PUT', `/admin/tournaments/${tournament.id}/courts`, { courts }); await refresh(); }, 'コートを保存しました');
      }}>
        <CourtFields courts={courts} onChange={setCourts} onRemove={({ from }) => {
          const used = from === null ? 0 : matches.filter((m) => saved[m.court - 1] === from).length;
          if (used) toast(`「${from}」を使う試合が${used}試合あるため、削除できません。先に対戦表で、ほかのコートに変えてください。`, 'warn');
          return !used;
        }} />
        <p><button type="submit" className="btn" disabled={pending || !changed}>コートを保存する</button></p>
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
    if (pending) return;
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
      <div ref={body} className="dialog-body"><TeamPicker value={picked} onChange={setPicked} exclude={exclude} error={error} onError={setError} onSubmit={() => void add()} /></div>
      <div className="actions">
        <button type="button" className="btn" onClick={onClose}>やめる</button>
        <button type="button" className="btn btn-primary" disabled={pending} onClick={add}>
          {names.length ? `${names.length}チームを追加する` : '追加する'}
        </button>
      </div>
    </Dialog>
  );
}
