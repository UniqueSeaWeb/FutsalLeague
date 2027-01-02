import { useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type { Entry, Member } from '../../../shared/types';
import { api, errorMessage } from '../api';
import { useLoad, useTitle } from '../hooks';
import { BackLink, Dialog, Field, Icon, Name, Notice, useAction, useFeedback } from '../ui';
import { AddTeamsDialog } from './AdminOverview';
import { useTournamentContext } from './context';
import { MyTag } from './MyTeam';

export function TeamsPage() {
  const { detail, canEditMembers, isAdmin, mine } = useTournamentContext();
  const { tournament, entries, members, matches } = detail;
  useTitle(`チーム - ${tournament.name}`);
  const [adding, setAdding] = useState(false);
  const finished = tournament.status === 'finished';
  const idle = matches.length > 0 && !finished
    ? entries.filter((e) => !e.withdrawn && !matches.some((m) => m.homeEntryId === e.id || m.awayEntryId === e.id)) : [];
  return (
    <>
      <div className="section-head">
        <h1>チーム</h1>
        {isAdmin && !finished && <button type="button" className="btn btn-primary" onClick={() => setAdding(true)}><Icon name="plus" />チームを追加する</button>}
      </div>
      {entries.length === 0
        ? <div className="card empty"><Icon name="users" /><p>参加チームはまだ登録されていません。</p></div>
        : canEditMembers && <p>{finished ? 'チームを選ぶと、メンバーとチーム名を直せます。チームを追加・削除するときは、「管理」で大会を「開催中」に戻してください。' : isAdmin ? 'チームを選ぶと、メンバーの登録、チーム名の変更、不参加の設定ができます。' : '自分のチームを選んで、メンバーを登録してください。'}</p>}
      {isAdmin && idle.length > 0 && (
        <Notice kind="warn">
          <p>{idle.map((e) => e.name).join('、')}の試合がまだ組まれていません。<Link to={`/t/${tournament.id}`} state={{ edit: true }}>対戦表を組み直す</Link></p>
        </Notice>
      )}
      <ul className="team-grid">
        {/* マイチームを先頭に出す */}
        {[...entries].sort((a, b) => Number(b.id === mine) - Number(a.id === mine)).map((e) => (
          <li key={e.id}>
            <Link className={`team-card${e.withdrawn ? ' is-out' : ''}${e.id === mine ? ' is-mine' : ''}`} to={`/t/${tournament.id}/teams/${e.id}`}>
              <span className="row-main">
                {e.id === mine && <MyTag />}
                <strong className="name-line"><Name text={e.name} />{e.withdrawn && <span>（棄権）</span>}</strong>
              </span>
              <span className="muted"><span className="sr-only">メンバー</span><span className="num">{members.filter((m) => m.entryId === e.id).length}</span>人</span>
              <Icon name="next" />
            </Link>
          </li>
        ))}
      </ul>
      {adding && <AddTeamsDialog onClose={() => setAdding(false)} />}
    </>
  );
}

/** 管理者向けのチームの設定 */
function TeamSettings({ entry }: { entry: Entry }) {
  const { detail, refresh } = useTournamentContext();
  const { tournament, matches, goals } = detail;
  const [renaming, setRenaming] = useState(false);
  const navigate = useNavigate();
  const { run, pending } = useAction();
  const { confirm } = useFeedback();
  const recorded = matches.some((m) =>
    (m.homeEntryId === entry.id || m.awayEntryId === entry.id) && (m.finished || goals.some((g) => g.matchId === m.id)));

  const leave = async () => {
    const ok = await confirm(recorded
      ? { title: `${entry.name}を棄権にしますか`, body: <p>終えた試合の記録は残し、これからの試合を対戦表から外します。空いた枠は、対戦表で組み直せます。</p>, action: '棄権にする', danger: true }
      : { title: `${entry.name}を不参加にしますか`, body: <p>登録したメンバーと対戦表の試合も削除します。空いた枠は、対戦表で組み直せます。</p>, action: '不参加にする', danger: true });
    if (!ok) return;
    await run(async () => {
      if (recorded) await api('PATCH', `/admin/entries/${entry.id}`, { withdrawn: true }, { retry: true });
      else {
        await api('DELETE', `/admin/entries/${entry.id}`);
        void navigate(`/t/${tournament.id}/teams`, { replace: true });
      }
      await refresh();
    }, recorded ? `${entry.name}を棄権にしました` : `${entry.name}を不参加にしました`, 'info');
  };
  const rejoin = () => run(async () => {
    await api('PATCH', `/admin/entries/${entry.id}`, { withdrawn: false }, { retry: true });
    await refresh();
  }, `${entry.name}を参加に戻しました`);

  return (
    <section className="card stack-tight" aria-labelledby="team-settings">
      <h2 id="team-settings">チームの設定</h2>
      <div className="button-row">
        <button type="button" className="btn btn-text" onClick={() => setRenaming(true)}><Icon name="pencil" />チーム名を変更する</button>
        {tournament.status !== 'finished' && (entry.withdrawn
          ? <button type="button" className="btn btn-text" disabled={pending} onClick={rejoin}>参加に戻す</button>
          : <button type="button" className="btn btn-danger" disabled={pending} onClick={leave}>{recorded ? '棄権にする' : '不参加にする'}</button>)}
      </div>
      {renaming && (
        <RenameDialog
          title="チーム名を変更" label="チーム名" initial={entry.name} hint="この大会の表示だけが変わります。過去の大会の記録は変わりません。"
          onClose={() => setRenaming(false)}
          onSave={async (name) => { await api('PATCH', `/admin/entries/${entry.id}`, { name }); await refresh(); }}
        />
      )}
    </section>
  );
}

export function TeamPage() {
  const { entryId } = useParams();
  const { detail, refresh, canEditMembers, isAdmin, mine, setMine } = useTournamentContext();
  const entry = detail.entries.find((e) => e.id === entryId);
  const isMine = entryId === mine;
  const members = detail.members.filter((m) => m.entryId === entryId);
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<Member | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const { run, pending } = useAction();
  const { confirm, toast } = useFeedback();
  useTitle(entry ? `${entry.name}のメンバー` : 'チーム');

  const back = <BackLink to={`/t/${detail.tournament.id}/teams`}>チーム一覧へ戻る</BackLink>;
  if (!entry) return <>{back}<h1>チームが見つかりません</h1></>;

  const add = async () => {
    const added = name.trim();
    const ok = await run(async () => {
      await api('POST', `/entries/${entry.id}/members`, { id: crypto.randomUUID(), name });
      await refresh();
    }, `${added}さんを登録しました`);
    if (ok) setName('');
    input.current?.focus();
  };
  const remove = async (m: Member) => {
    const ok = await confirm({
      title: 'メンバーを削除しますか', body: <p>{m.name}さんを{entry.name}から削除します。</p>, action: '削除する', danger: true,
    });
    if (ok) await run(async () => { await api('DELETE', `/members/${m.id}`, undefined, { retry: true }); await refresh(); }, `${m.name}さんを削除しました`, 'info');
  };

  return (
    <>
      {back}
      <div>
        {isMine && <MyTag />}
        <h1>{entry.name}{entry.withdrawn && '（棄権）'}</h1>
        <p className="muted">メンバー<span className="num">{members.length}</span>人</p>
      </div>
      <button
        type="button" className={`btn ${isMine ? 'btn-text' : 'btn-wide'}`}
        onClick={() => { setMine(isMine ? '' : entry.id); toast(isMine ? 'マイチームの登録を解除しました' : 'マイチームに登録しました', isMine ? 'info' : 'success'); }}
      >
        {isMine ? 'マイチームの登録を解除する' : 'マイチームに登録する'}
      </button>
      {canEditMembers && <PastMembers key={`${entry.id}-${entry.name}`} entryId={entry.id} registered={members.map((m) => m.name)} />}
      {canEditMembers
        ? (
          <form className="inline-form card" onSubmit={(e) => { e.preventDefault(); void add(); }}>
            <Field label="追加する人の名前">
              {(p) => <input {...p} ref={input} type="text" required maxLength={30} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />}
            </Field>
            <button type="submit" className="btn btn-primary" disabled={pending}><Icon name="plus" />登録する</button>
          </form>
        )
        : <Notice><p>大会が終了したため、メンバーは変更できません。</p></Notice>}
      {members.length === 0 && <div className="card empty"><Icon name="users" /><p>メンバーはまだ登録されていません。</p></div>}
      <ul className="rows rows-2 card">
        {members.map((m) => (
          <li key={m.id} className="row">
            <span className="row-main"><strong><Name text={m.name} /></strong></span>
            {canEditMembers && (
              <>
                <button type="button" className="btn-icon" aria-label={`${m.name}さんの名前を変更`} onClick={() => setEditing(m)}><Icon name="pencil" /></button>
                <button type="button" className="btn-icon" aria-label={`${m.name}さんを削除`} disabled={pending} onClick={() => remove(m)}><Icon name="trash" /></button>
              </>
            )}
          </li>
        ))}
      </ul>
      {isAdmin && <TeamSettings entry={entry} />}
      {editing && (
        <RenameDialog
          title="名前を変更" label="名前" initial={editing.name} onClose={() => setEditing(null)}
          onSave={async (next) => { await api('PATCH', `/members/${editing.id}`, { name: next }); await refresh(); }}
        />
      )}
    </>
  );
}

/** 同じ名前のチームで以前登録されたメンバーから選んで、まとめて登録する */
function PastMembers({ entryId, registered }: { entryId: string; registered: string[] }) {
  const { refresh } = useTournamentContext();
  const { data } = useLoad<string[]>(`/entries/${entryId}/past-members`);
  const [picked, setPicked] = useState<string[]>([]);
  const { run, pending } = useAction();
  const names = (data ?? []).filter((n) => !registered.includes(n));
  const chosen = names.filter((n) => picked.includes(n));
  if (names.length === 0) return null;

  const add = () => run(async () => {
    await api('POST', `/entries/${entryId}/members/batch`, { names: chosen }, { retry: true });
    setPicked([]);
    await refresh();
  }, `${chosen.length}人を登録しました`);
  return (
    <form className="stack-tight card" onSubmit={(e) => { e.preventDefault(); void add(); }}>
      <fieldset className="chips">
        <legend>過去に参加したメンバーから選ぶ</legend>
        {names.map((n) => (
          <label key={n} className="chip">
            <input type="checkbox" checked={chosen.includes(n)} onChange={() => setPicked(chosen.includes(n) ? chosen.filter((v) => v !== n) : [...chosen, n])} />
            <span><Icon name={chosen.includes(n) ? 'check' : 'plus'} /><Name text={n} /></span>
          </label>
        ))}
      </fieldset>
      <button type="submit" className="btn btn-wide" disabled={pending || chosen.length === 0}>
        {chosen.length ? `選んだ${chosen.length}人を登録する` : '選んで登録する'}
      </button>
    </form>
  );
}

export function RenameDialog({ title, label, initial, hint, onSave, onClose }: {
  title: string; label: string; initial: string; hint?: string;
  onSave: (name: string) => Promise<void>; onClose: () => void;
}) {
  const [name, setName] = useState(initial);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { toast } = useFeedback();
  return (
    <Dialog title={title} onClose={onClose}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          setBusy(true);
          try { await onSave(name); toast('変更を保存しました'); onClose(); } catch (err) { setError(errorMessage(err)); setBusy(false); }
        }}
      >
        <div className="dialog-body stack">
          <Field label={label} error={error} {...(hint && { hint })}>
            {(p) => <input {...p} type="text" required maxLength={30} autoComplete="off" data-autofocus value={name} onChange={(e) => { setName(e.target.value); setError(''); }} />}
          </Field>
        </div>
        <div className="actions">
          <button type="button" className="btn" onClick={onClose}>やめる</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>保存する</button>
        </div>
      </form>
    </Dialog>
  );
}
