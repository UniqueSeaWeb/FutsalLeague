import { useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useParams } from 'react-router';
import { formatTime, isPast } from '../../../shared/date';
import { scoreOf } from '../../../shared/standings';
import type { Match } from '../../../shared/types';
import { useIsAdmin } from '../api';
import { useMyTeam, useNow, useTitle, useTournament } from '../hooks';
import { Field, formatDate, Icon, LoadError, Loading, Name, Notice, Phrased, StatusTag } from '../ui';
import { AdminSchedule } from './AdminSchedule';
import { useTournamentContext, type TournamentContext } from './context';
import { UnconfirmedMatches } from './UnconfirmedMatches';

export function TournamentLayout() {
  const { id = '' } = useParams();
  return <TournamentView key={id} id={id} />;
}

function TournamentView({ id }: { id: string }) {
  const { detail, error, refresh } = useTournament(id);
  const isAdmin = useIsAdmin();

  if (!detail || error?.notFound) {
    return (
      <div className="page stack">
        {error?.notFound && <><Notice kind="error"><p>{error.message}</p></Notice><p><Link to="/">大会一覧へ戻る</Link></p></>}
        {error && !error.notFound && <LoadError message={error.message} onRetry={refresh} />}
        {!error && <Loading />}
      </div>
    );
  }

  const { tournament, entries } = detail;
  const names = new Map(entries.map((e) => [e.id, e.name]));
  const context: TournamentContext = {
    detail, refresh, isAdmin,
    canEditMembers: tournament.status !== 'finished' || isAdmin,
    canEditScores: tournament.status === 'active' || isAdmin,
    nameOf: (entryId) => names.get(entryId) ?? '不明なチーム',
  };
  const finished = detail.matches.filter((m) => m.finished).length;
  return (
    <>
      <div className="title-bar">
        <div className="title-inner">
          <p className="title-meta"><StatusTag status={tournament.status} />{formatDate(tournament.heldOn)}</p>
          <p className="title-name"><Phrased text={tournament.name} /></p>
          {detail.matches.length > 0 && (
            <div className="title-progress">
              <progress aria-label="終了した試合" max={detail.matches.length} value={finished} />
              <p><span className="num">{finished}</span> / <span className="num">{detail.matches.length}</span> 試合終了</p>
            </div>
          )}
        </div>
      </div>
      <nav className="tabs" aria-label="大会メニュー">
        <ul>
          <li><NavLink to={`/t/${id}`} end><Icon name="calendar" />対戦表</NavLink></li>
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
function MatchCard({ match, mine, now }: { match: Match; mine: string; now: Date }) {
  const { detail, nameOf } = useTournamentContext();
  const score = scoreOf(match, detail.goals);
  const started = match.finished || score.home + score.away > 0;
  const { heldOn, status } = detail.tournament;
  const late = !match.finished && status === 'active' && isPast(heldOn, match.startMin + match.durationMin, now);
  const state = match.finished ? '確定' : late ? '未確定' : started ? '試合中' : '';
  const side = (id: string) => (
    <span className={`team${id === mine ? ' mine' : ''}`}><Name text={nameOf(id)} lines={2} /></span>
  );
  return (
    <Link
      className={`match-card${late ? ' is-late' : started && !match.finished ? ' is-live' : ''}`}
      to={`/t/${detail.tournament.id}/matches/${match.id}`}
    >
      <span className="match-head">
        <span>コート<span className="num">{match.court}</span></span>
        {state && <span className="match-state">{state}</span>}
      </span>
      {side(match.homeEntryId)}
      <span className="score">
        {started
          ? <span className="num">{score.home}<span className="dash">-</span>{score.away}</span>
          : <span className="versus">対</span>}
      </span>
      {side(match.awayEntryId)}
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
  const { detail, nameOf, isAdmin } = useTournamentContext();
  const { tournament, entries, matches, goals } = detail;
  const now = useNow();
  useTitle(`対戦表 - ${tournament.name}`);
  const [saved, setMine] = useMyTeam(tournament.id);
  const mine = entries.some((e) => e.id === saved) ? saved : '';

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

  const shown = mine ? matches.filter((m) => m.homeEntryId === mine || m.awayEntryId === mine) : matches;
  // 得点が入っている試合は、確定を忘れていても「次の試合」にはしない
  const next = mine ? shown.find((m) => !m.finished && !goals.some((g) => g.matchId === m.id)) : undefined;
  const times = [...new Set(shown.map((m) => m.startMin))];

  return (
    <>
      <div className="section-head">
        <h1>対戦表</h1>
        {isAdmin && <button type="button" className="btn" onClick={onEdit}><Icon name="pencil" />対戦表を編集する</button>}
      </div>
      <Field label="自分のチーム">
        {(p) => (
          <select {...p} value={mine} onChange={(e) => setMine(e.target.value)}>
            <option value="">選択しない（すべての試合を表示）</option>
            {entries.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
        )}
      </Field>
      <UnconfirmedMatches />
      {next && tournament.status !== 'finished' && (
        <p className="next-match">
          <span className="next-time num">{formatTime(next.startMin)}</span>
          <span>
            <strong>次の試合はコート<span className="num">{next.court}</span></strong>
            <span className="opponent"><span>対</span><Name text={nameOf(next.homeEntryId === mine ? next.awayEntryId : next.homeEntryId)} lines={2} /></span>
          </span>
        </p>
      )}
      {shown.length === 0 && <p>このチームの試合はまだありません。</p>}
      <ol className="timeline">
        {times.map((time) => (
          <li key={time}>
            <h2 className="num">{formatTime(time)}</h2>
            <ul>
              {shown.filter((m) => m.startMin === time).map((m) => <li key={m.id}><MatchCard match={m} mine={mine} now={now} /></li>)}
            </ul>
          </li>
        ))}
      </ol>
    </>
  );
}
