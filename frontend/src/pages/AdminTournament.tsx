import { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate, useOutletContext, useParams } from 'react-router';
import type { Entry, TournamentDetail, TournamentStatus } from '../../../shared/types';
import { api } from '../api';
import { useTitle, useTournament } from '../hooks';
import { Dialog, Field, formatDate, Icon, LoadError, Loading, Notice, StatusTag, useAction, useFeedback } from '../ui';
import { TeamPicker } from './AdminNew';
import { RenameDialog } from './Teams';

interface AdminContext { detail: TournamentDetail; refresh: () => Promise<void> }
export const useAdminContext = () => useOutletContext<AdminContext>();

export function AdminTournament() {
  const { id = '' } = useParams();
  return <AdminView key={id} id={id} />;
}

function AdminView({ id }: { id: string }) {
  const { detail, error, refresh } = useTournament(id);
  if (!detail) {
    return (
      <div className="page stack">
        {error ? <LoadError message={error.message} onRetry={refresh} /> : <Loading />}
        <p><Link to="/admin">大会の管理へ戻る</Link></p>
      </div>
    );
  }
  const { tournament } = detail;
  return (
    <>
      <div className="title-bar">
        <p className="title-name">{tournament.name}</p>
        <p className="title-meta"><StatusTag status={tournament.status} />{formatDate(tournament.heldOn)}</p>
        <Link className="title-admin" to={`/t/${id}`}><Icon name="ball" />参加者の画面を見る</Link>
      </div>
      <nav className="tabs" aria-label="大会の管理メニュー">
        <ul>
          <li><NavLink to={`/admin/t/${id}`} end><Icon name="settings" />進行</NavLink></li>
          <li><NavLink to={`/admin/t/${id}/teams`}><Icon name="users" />チーム</NavLink></li>
          <li><NavLink to={`/admin/t/${id}/schedule`}><Icon name="calendar" />対戦表</NavLink></li>
        </ul>
      </nav>
      <div className="page stack">
        {error && <Notice kind="warn"><p>最新の情報を取得できていません。{error.message}</p></Notice>}
        <Outlet context={{ detail, refresh } satisfies AdminContext} />
      </div>
    </>
  );
}

// ---- 進行 ----

const STEPS: { status: TournamentStatus; label: string; note: string }[] = [
  { status: 'preparing', label: '準備中', note: '参加者はメンバー登録だけできます。' },
  { status: 'active', label: '開催中', note: '参加者は得点入力とメンバー登録ができます。' },
  { status: 'finished', label: '終了', note: '参加者は見るだけになります。記録の訂正は管理者だけができます。' },
];

export function AdminOverview() {
  const { detail, refresh } = useAdminContext();
  const { tournament, matches } = detail;
  useTitle(`進行 - ${tournament.name}`);
  const navigate = useNavigate();
  const { run, pending } = useAction();
  const { confirm, toast } = useFeedback();
  const [name, setName] = useState(tournament.name);
  const [heldOn, setHeldOn] = useState(tournament.heldOn);
  const unfinished = matches.filter((m) => !m.finished).length;
  const url = `${location.origin}${location.pathname}#/t/${tournament.id}`;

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
    if (ok) await run(async () => { await api('DELETE', `/admin/tournaments/${tournament.id}`); void navigate('/admin', { replace: true }); }, '大会を削除しました');
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); toast('URLをコピーしました'); }
    catch { toast('コピーできませんでした。表示されているURLを選択してコピーしてください。', 'error'); }
  };

  return (
    <>
      <h1>大会の進行</h1>
      <ol className="steps">
        {STEPS.map((s) => {
          const current = s.status === tournament.status;
          return (
            <li key={s.status} className={current ? 'is-current' : ''} aria-current={current ? 'step' : undefined}>
              <div className="row-main"><strong>{s.label}</strong><span className="muted">{s.note}</span></div>
              {current
                ? <span className="current-label"><Icon name="check" />現在</span>
                : <button type="button" className="btn" disabled={pending} onClick={() => changeStatus(s.status)}>{s.label}にする</button>}
            </li>
          );
        })}
      </ol>

      <section className="stack-tight" aria-labelledby="share">
        <h2 id="share">参加者に知らせる</h2>
        <p>このURLを送ると、ログインなしで対戦表の確認や得点入力ができます。</p>
        <p className="url">{url}</p>
        <p><button type="button" className="btn" onClick={copy}><Icon name="link" />URLをコピーする</button></p>
      </section>

      <section className="stack-tight" aria-labelledby="info">
        <h2 id="info">大会の情報</h2>
        <form className="form-grid" onSubmit={(e) => {
          e.preventDefault();
          void run(async () => { await api('PATCH', `/admin/tournaments/${tournament.id}`, { name, heldOn }, { retry: true }); await refresh(); }, '変更を保存しました');
        }}>
          <Field label="大会名">{(p) => <input {...p} type="text" required maxLength={50} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />}</Field>
          <Field label="開催日">{(p) => <input {...p} type="date" required value={heldOn} onChange={(e) => setHeldOn(e.target.value)} />}</Field>
          <button type="submit" className="btn" disabled={pending || (name === tournament.name && heldOn === tournament.heldOn)}>変更を保存する</button>
        </form>
      </section>

      <section className="stack-tight" aria-labelledby="delete">
        <h2 id="delete">大会の削除</h2>
        <p><button type="button" className="btn btn-danger" disabled={pending} onClick={remove}><Icon name="trash" />この大会を削除する</button></p>
      </section>
    </>
  );
}

// ---- チーム ----

export function AdminTeams() {
  const { detail, refresh } = useAdminContext();
  const { tournament, entries, members, matches, goals } = detail;
  useTitle(`チーム - ${tournament.name}`);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<Entry | null>(null);
  const { run, pending } = useAction();
  const { confirm } = useFeedback();

  const hasRecord = (e: Entry) => matches.some((m) =>
    (m.homeEntryId === e.id || m.awayEntryId === e.id) && (m.finished || goals.some((g) => g.matchId === m.id)));

  const leave = async (e: Entry) => {
    const recorded = hasRecord(e);
    const ok = await confirm(recorded
      ? { title: `${e.name}を棄権にしますか`, body: <p>終えた試合の記録は残し、これからの試合を対戦表から外します。空いた枠は、対戦表で組み直せます。</p>, action: '棄権にする', danger: true }
      : { title: `${e.name}を不参加にしますか`, body: <p>登録したメンバーと対戦表の試合も削除します。空いた枠は、対戦表で組み直せます。</p>, action: '不参加にする', danger: true });
    if (!ok) return;
    await run(async () => {
      if (recorded) await api('PATCH', `/admin/entries/${e.id}`, { withdrawn: true }, { retry: true });
      else await api('DELETE', `/admin/entries/${e.id}`);
      await refresh();
    }, recorded ? `${e.name}を棄権にしました` : `${e.name}を不参加にしました`);
  };
  const rejoin = (e: Entry) => run(async () => {
    await api('PATCH', `/admin/entries/${e.id}`, { withdrawn: false }, { retry: true });
    await refresh();
  }, `${e.name}を参加に戻しました`);

  const idle = matches.length > 0
    ? entries.filter((e) => !e.withdrawn && !matches.some((m) => m.homeEntryId === e.id || m.awayEntryId === e.id)) : [];

  return (
    <>
      <div className="section-head">
        <h1>参加チーム</h1>
        <p className="muted"><span className="num">{entries.filter((e) => !e.withdrawn).length}</span>チーム</p>
      </div>
      <p><button type="button" className="btn btn-primary" onClick={() => setAdding(true)}><Icon name="plus" />チームを追加する</button></p>
      {idle.length > 0 && (
        <Notice kind="warn">
          <p>{idle.map((e) => e.name).join('、')}の試合がまだ組まれていません。<Link to={`/admin/t/${tournament.id}/schedule`}>対戦表を組み直す</Link></p>
        </Notice>
      )}
      <ul className="rows">
        {entries.map((e) => (
          <li key={e.id} className="row">
            <span className="row-main">
              <strong>{e.name}{e.withdrawn && '（棄権）'}</strong>
              <Link to={`/t/${tournament.id}/teams/${e.id}`}>メンバー{members.filter((m) => m.entryId === e.id).length}人</Link>
            </span>
            <button type="button" className="btn-icon" aria-label={`${e.name}の名前を変更`} onClick={() => setEditing(e)}><Icon name="pencil" /></button>
            {e.withdrawn
              ? <button type="button" className="btn" disabled={pending} onClick={() => rejoin(e)}>参加に戻す</button>
              : <button type="button" className="btn" disabled={pending} onClick={() => leave(e)}>{hasRecord(e) ? '棄権' : '不参加'}</button>}
          </li>
        ))}
      </ul>
      {adding && <AddTeamsDialog detail={detail} refresh={refresh} onClose={() => setAdding(false)} />}
      {editing && (
        <RenameDialog
          title="チーム名を変更" label="チーム名" initial={editing.name} hint="この大会の表示だけが変わります。過去の大会の記録は変わりません。"
          onClose={() => setEditing(null)}
          onSave={async (name) => { await api('PATCH', `/admin/entries/${editing.id}`, { name }); await refresh(); }}
        />
      )}
    </>
  );
}

function AddTeamsDialog({ detail, refresh, onClose }: AdminContext & { onClose: () => void }) {
  const [names, setNames] = useState<string[]>([]);
  const { run, pending } = useAction();
  const add = async () => {
    const ok = await run(async () => {
      await api('POST', `/admin/tournaments/${detail.tournament.id}/entries`, { names });
      await refresh();
    }, `${names.length}チームを追加しました`);
    if (ok) onClose();
  };
  return (
    <Dialog title="チームを追加" onClose={onClose}>
      <div className="dialog-body"><TeamPicker value={names} onChange={setNames} exclude={detail.entries.map((e) => e.name)} /></div>
      <div className="actions">
        <button type="button" className="btn" onClick={onClose}>やめる</button>
        <button type="button" className="btn btn-primary" disabled={pending || names.length === 0} onClick={add}>
          {names.length ? `${names.length}チームを追加する` : '追加する'}
        </button>
      </div>
    </Dialog>
  );
}
