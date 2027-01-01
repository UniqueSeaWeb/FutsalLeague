import { useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import type { Member } from '../../../shared/types';
import { api, errorMessage } from '../api';
import { useTitle } from '../hooks';
import { Dialog, Field, Icon, Notice, useAction, useFeedback } from '../ui';
import { useTournamentContext } from './Tournament';

export function TeamsPage() {
  const { detail, canEditMembers } = useTournamentContext();
  useTitle(`チーム - ${detail.tournament.name}`);
  return (
    <>
      <h1>チーム</h1>
      {detail.entries.length === 0
        ? <p>参加チームはまだ登録されていません。</p>
        : canEditMembers && <p>自分のチームを選んで、メンバーを登録してください。</p>}
      <ul className="rows">
        {detail.entries.map((e) => (
          <li key={e.id}>
            <Link className="row-link" to={`/t/${detail.tournament.id}/teams/${e.id}`}>
              <span className="row-main"><strong>{e.name}{e.withdrawn && '（棄権）'}</strong></span>
              <span className="muted"><span className="num">{detail.members.filter((m) => m.entryId === e.id).length}</span>人</span>
              <Icon name="next" />
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

export function TeamPage() {
  const { entryId } = useParams();
  const { detail, refresh, canEditMembers } = useTournamentContext();
  const entry = detail.entries.find((e) => e.id === entryId);
  const members = detail.members.filter((m) => m.entryId === entryId);
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<Member | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const { run, pending } = useAction();
  const { confirm } = useFeedback();
  useTitle(entry ? `${entry.name}のメンバー` : 'チーム');

  const back = <p><Link className="back" to={`/t/${detail.tournament.id}/teams`}><Icon name="back" />チーム一覧へ戻る</Link></p>;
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
    if (ok) await run(async () => { await api('DELETE', `/members/${m.id}`, undefined, { retry: true }); await refresh(); }, `${m.name}さんを削除しました`);
  };

  return (
    <>
      {back}
      <div className="section-head">
        <h1>{entry.name}</h1>
        <p className="muted">メンバー<span className="num"> {members.length}</span>人</p>
      </div>
      {canEditMembers
        ? (
          <form className="inline-form" onSubmit={(e) => { e.preventDefault(); void add(); }}>
            <Field label="追加する人の名前">
              {(p) => <input {...p} ref={input} type="text" required maxLength={30} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />}
            </Field>
            <button type="submit" className="btn btn-primary" disabled={pending}><Icon name="plus" />登録する</button>
          </form>
        )
        : <Notice><p>大会が終了したため、メンバーは変更できません。</p></Notice>}
      {members.length === 0 && <p className="muted">メンバーはまだ登録されていません。</p>}
      <ul className="rows">
        {members.map((m) => (
          <li key={m.id} className="row">
            <span className="row-main"><strong>{m.name}</strong></span>
            {canEditMembers && (
              <>
                <button type="button" className="btn-icon" aria-label={`${m.name}さんの名前を変更`} onClick={() => setEditing(m)}><Icon name="pencil" /></button>
                <button type="button" className="btn-icon" aria-label={`${m.name}さんを削除`} disabled={pending} onClick={() => remove(m)}><Icon name="trash" /></button>
              </>
            )}
          </li>
        ))}
      </ul>
      {editing && (
        <RenameDialog
          title="名前を変更" label="名前" initial={editing.name} onClose={() => setEditing(null)}
          onSave={async (next) => { await api('PATCH', `/members/${editing.id}`, { name: next }); await refresh(); }}
        />
      )}
    </>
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
          {error && <Notice kind="error"><p>{error}</p></Notice>}
          <Field label={label} {...(hint && { hint })}>
            {(p) => <input {...p} type="text" required maxLength={30} autoComplete="off" autoFocus value={name} onChange={(e) => setName(e.target.value)} />}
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
