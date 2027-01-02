import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, NavLink, Outlet, useLocation, useOutletContext, useParams } from 'react-router';
import { formatTime, isPast } from '../../../shared/date';
import { scoreOf } from '../../../shared/standings';
import type { Match } from '../../../shared/types';
import { useIsAdmin } from '../api';
import { useMyTeam, useNow, useTitle, useTournament } from '../hooks';
import { formatDate, Icon, LoadError, Loading, Notice, Phrased, StatusTag, TeamName, useFeedback } from '../ui';
import { AdminSchedule } from './AdminSchedule';
import { CourtName } from './CourtName';
import { useTournamentContext, type TournamentContext } from './context';
import { FinishPrompt } from './FinishPrompt';
import { MyTeamCard } from './MyTeam';
import { UnconfirmedMatches } from './UnconfirmedMatches';

export function TournamentLayout() {
  const { id = '' } = useParams();
  return <TournamentView key={id} id={id} />;
}

/** 最新の情報を読み込むボタン。自動の更新を待たずに確かめたいときに使う */
function ReloadButton({ refresh }: { refresh: () => Promise<boolean> }) {
  const [state, setState] = useState<'idle' | 'loading' | 'done'>('idle');
  const { toast } = useFeedback();
  useEffect(() => {
    if (state !== 'done') return;
    const timer = setTimeout(() => setState('idle'), 2000);
    return () => clearTimeout(timer);
  }, [state]);
  const reload = async () => {
    if (state === 'loading') return;
    setState('loading');
    // すぐに終わっても、更新したことが見て分かるように少し待つ
    const [ok] = await Promise.all([refresh(), new Promise((resolve) => setTimeout(resolve, 600))]);
    setState(ok ? 'done' : 'idle');
    if (!ok) toast('最新の情報を取得できませんでした。通信状況を確かめて、もう一度押してください。', 'error');
  };
  return (
    <>
      <button type="button" className={`account reload is-${state}`} aria-label="最新の情報に更新" onClick={reload}>
        <Icon name={state === 'done' ? 'check' : 'reload'} /><span>更新</span>
      </button>
      <span className="sr-only" role="status">{state === 'done' ? '最新の情報に更新しました' : ''}</span>
    </>
  );
}

function TournamentView({ id }: { id: string }) {
  const { detail, error, refresh } = useTournament(id);
  const { pathname } = useLocation();
  const slot = useOutletContext<HTMLElement | null>();
  const isAdmin = useIsAdmin();
  const { mine, setMine, later, askLater } = useMyTeam(id, detail?.entries ?? []);
  const [onlyMine, setOnlyMine] = useState(false);

  if (!detail || error?.notFound) {
    return (
      <div className="page stack">
        {error?.notFound && <><Notice kind="error"><p>{error.message}</p></Notice><p><Link className="btn btn-text" to="/">トップへ戻る</Link></p></>}
        {error && !error.notFound && <LoadError message={error.message} onRetry={refresh} />}
        {!error && <Loading />}
      </div>
    );
  }

  const { tournament, entries } = detail;
  const names = new Map(entries.map((e) => [e.id, e.name]));
  const context: TournamentContext = {
    detail, refresh, isAdmin, mine, setMine, later, askLater, onlyMine, setOnlyMine,
    canEditMembers: tournament.status !== 'finished' || isAdmin,
    canEditScores: tournament.status === 'active' || isAdmin,
    nameOf: (entryId) => names.get(entryId) ?? '不明なチーム',
  };
  const finished = detail.matches.filter((m) => m.finished).length;
  // 試合の画面は対戦表の中にあるので、メニューでは対戦表を示す
  const inMatch = pathname.startsWith(`/t/${id}/matches/`);
  return (
    <>
      {slot && createPortal(<ReloadButton refresh={refresh} />, slot)}
      <div className="title-bar">
        <div className="title-inner">
          <p className="title-meta">
            <StatusTag status={tournament.status} />{formatDate(tournament.heldOn)}
            {detail.matches.length > 0 && <span className="title-count"><span className="num">{finished}</span> / <span className="num">{detail.matches.length}</span> 試合終了</span>}
          </p>
          <p className="title-name"><Phrased text={tournament.name} /></p>
          {detail.matches.length > 0 && (
            <progress aria-label="終了した試合" max={detail.matches.length} value={finished} />
          )}
        </div>
      </div>
      <nav className="tabs" aria-label="大会メニュー">
        <ul>
          <li><NavLink to={`/t/${id}`} end className={({ isActive }) => (isActive || inMatch ? 'active' : '')}><Icon name="calendar" />対戦表</NavLink></li>
          <li><NavLink to={`/t/${id}/ranking`}><Icon name="trophy" />順位</NavLink></li>
          <li><NavLink to={`/t/${id}/scorers`}><Icon name="ball" />得点</NavLink></li>
          <li><NavLink to={`/t/${id}/teams`}><Icon name="users" />チーム</NavLink></li>
          {isAdmin && <li><NavLink to={`/t/${id}/manage`}><Icon name="settings" />管理</NavLink></li>}
        </ul>
      </nav>
      <div className="page page-tabs stack">
        {error && <Notice kind="warn"><p>最新の情報を取得できていません。{error.message}</p></Notice>}
        <Outlet context={context} />
      </div>
    </>
  );
}

/** 対戦表の1試合 */
function MatchCard({ match, now }: { match: Match; now: Date }) {
  const { detail, nameOf, mine, canEditScores } = useTournamentContext();
  const score = scoreOf(match, detail.goals);
  const started = match.finished || score.home + score.away > 0;
  const { heldOn, status } = detail.tournament;
  const late = !match.finished && status === 'active' && isPast(heldOn, match.startMin + match.durationMin, now);
  const state = match.finished ? '確定' : late ? '未確定' : started ? '試合中' : '';
  const isMine = match.homeEntryId === mine || match.awayEntryId === mine;
  const side = (id: string, own: number, other: number) => (
    <span className={`team${id === mine ? ' mine' : ''}${match.finished && own < other ? ' lost' : ''}`}><TeamName text={nameOf(id)} /></span>
  );
  return (
    <Link
      className={`match-card${isMine ? ' is-mine' : ''}${late ? ' is-late' : started && !match.finished ? ' is-live' : ''}`}
      to={`/t/${detail.tournament.id}/matches/${match.id}`}
    >
      <span className="match-court">
        <span className="match-place"><CourtName court={match.court} /></span>
        {isMine && <span className="sr-only">マイチームの試合</span>}
        <span className="match-go">{canEditScores && status !== 'preparing' && !match.finished ? '得点を入力' : '詳細'}<Icon name="next" /></span>
      </span>
      {side(match.homeEntryId, score.home, score.away)}
      <span className="score">
        {started
          ? <span className="num">{score.home}<span className="dash">-</span>{score.away}</span>
          : <span className="versus">対</span>}
        {state && <span className="match-state">{state}</span>}
      </span>
      {side(match.awayEntryId, score.away, score.home)}
    </Link>
  );
}

/** 対戦表。管理者は同じ画面のまま編集に切り替えられる */
export function MatchesPage() {
  const { detail, isAdmin } = useTournamentContext();
  const state = useLocation().state as { edit?: boolean } | null;
  const [editing, setEditing] = useState(Boolean(state?.edit));
  if (isAdmin && (editing || detail.matches.length === 0)) {
    return <AdminSchedule onEdit={() => setEditing(true)} onClose={() => setEditing(false)} />;
  }
  return <MatchList onEdit={() => setEditing(true)} />;
}

function MatchList({ onEdit }: { onEdit: () => void }) {
  const { detail, isAdmin, mine, onlyMine, setOnlyMine } = useTournamentContext();
  const { tournament, matches } = detail;
  const now = useNow();
  useTitle(`対戦表 - ${tournament.name}`);

  if (matches.length === 0) {
    return (
      <>
        <h1>対戦表</h1>
        <div className="card empty">
          <Icon name="calendar" />
          <p>対戦表はまだありません。決まりしだい、ここに表示されます。</p>
          {tournament.status !== 'finished' && <Link className="btn btn-primary" to={`/t/${tournament.id}/teams`}>先にメンバーを登録する</Link>}
        </div>
      </>
    );
  }

  const shown = mine && onlyMine ? matches.filter((m) => m.homeEntryId === mine || m.awayEntryId === mine) : matches;
  // 開催中は、終わった試合を後ろに回して、いま必要な試合を先に見せる
  const open = shown.filter((m) => !m.finished);
  const done = shown.filter((m) => m.finished);
  const split = tournament.status === 'active' && open.length > 0 && done.length > 0;
  const Time = split ? 'h3' : 'h2';
  const timeline = (list: Match[]) => (
    <ol className="timeline">
      {/* 開始が同じでも長さが違う試合は、終了時間を示すために分ける */}
      {[...new Map(list.map((m) => [`${m.startMin}-${m.durationMin}`, m])).values()].map(({ startMin, durationMin }) => (
        <li key={`${startMin}-${durationMin}`}>
          <Time className="num">{formatTime(startMin)}<span className="until">〜{formatTime(startMin + durationMin)}</span></Time>
          <ul>
            {list.filter((m) => m.startMin === startMin && m.durationMin === durationMin).map((m) => <li key={m.id}><MatchCard match={m} now={now} /></li>)}
          </ul>
        </li>
      ))}
    </ol>
  );

  return (
    <>
      <div className="section-head">
        <h1>対戦表</h1>
        {isAdmin && <button type="button" className="btn" onClick={onEdit}><Icon name="pencil" />対戦表を編集する</button>}
      </div>
      <FinishPrompt />
      <MyTeamCard />
      <UnconfirmedMatches />
      {mine && (
        <fieldset className="segment">
          <legend className="sr-only">表示する試合</legend>
          <label><input type="radio" name="scope" checked={!onlyMine} onChange={() => setOnlyMine(false)} /><span>すべての試合</span></label>
          <label><input type="radio" name="scope" checked={onlyMine} onChange={() => setOnlyMine(true)} /><span>マイチームだけ</span></label>
        </fieldset>
      )}
      {shown.length === 0 && <p>このチームの試合はまだありません。</p>}
      {split ? (
        <>
          <section className="stack-tight" aria-labelledby="upcoming"><h2 id="upcoming">いま・これからの試合</h2>{timeline(open)}</section>
          <section className="stack-tight" aria-labelledby="done"><h2 id="done">終わった試合</h2>{timeline(done)}</section>
        </>
      ) : timeline(shown)}
    </>
  );
}
