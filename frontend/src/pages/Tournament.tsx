import { Link, NavLink, Outlet, useOutletContext, useParams } from 'react-router';
import { formatTime } from '../../../shared/date';
import { scoreOf } from '../../../shared/standings';
import type { Match, TournamentDetail } from '../../../shared/types';
import { useIsAdmin } from '../api';
import { useMyTeam, useTitle, useTournament } from '../hooks';
import { Field, formatDate, Icon, LoadError, Loading, Notice, StatusTag } from '../ui';

export interface TournamentContext {
  detail: TournamentDetail;
  refresh: () => Promise<void>;
  isAdmin: boolean;
  canEditMembers: boolean;
  canEditScores: boolean;
  nameOf: (entryId: string) => string;
}
export const useTournamentContext = () => useOutletContext<TournamentContext>();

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
  return (
    <>
      <div className="title-bar">
        <p className="title-name">{tournament.name}</p>
        <p className="title-meta"><StatusTag status={tournament.status} />{formatDate(tournament.heldOn)}</p>
        {isAdmin && <Link className="title-admin" to={`/admin/t/${id}`}><Icon name="settings" />大会を管理する</Link>}
      </div>
      <nav className="tabs" aria-label="大会メニュー">
        <ul>
          <li><NavLink to={`/t/${id}`} end><Icon name="calendar" />対戦表</NavLink></li>
          <li><NavLink to={`/t/${id}/ranking`}><Icon name="trophy" />順位</NavLink></li>
          <li><NavLink to={`/t/${id}/scorers`}><Icon name="ball" />得点</NavLink></li>
          <li><NavLink to={`/t/${id}/teams`}><Icon name="users" />チーム</NavLink></li>
        </ul>
      </nav>
      <div className="page stack">
        {error && <Notice kind="warn"><p>最新の情報を取得できていません。{error.message}</p></Notice>}
        <Outlet context={context} />
      </div>
    </>
  );
}

/** 対戦表の1試合 */
export function MatchRow({ match, detail, nameOf, mine }: {
  match: Match; detail: TournamentDetail; nameOf: (id: string) => string; mine: string;
}) {
  const score = scoreOf(match, detail.goals);
  const started = match.finished || score.home + score.away > 0;
  const cls = (id: string) => (id === mine ? 'team mine' : 'team');
  return (
    <Link className={`match-row${match.finished ? ' is-finished' : ''}`} to={`/t/${detail.tournament.id}/matches/${match.id}`}>
      <span className="court-no">コート<span className="num">{match.court}</span></span>
      <span className={`${cls(match.homeEntryId)} home`}>{nameOf(match.homeEntryId)}</span>
      <span className="score">
        {started
          ? <span className="num">{score.home}<span className="dash">-</span>{score.away}</span>
          : <span className="versus">対</span>}
      </span>
      <span className={cls(match.awayEntryId)}>{nameOf(match.awayEntryId)}</span>
      <span className="match-state">{match.finished ? '確定' : started ? '試合中' : ''}</span>
    </Link>
  );
}

export function MatchesPage() {
  const { detail, nameOf, isAdmin } = useTournamentContext();
  const { tournament, entries, matches } = detail;
  useTitle(`対戦表 - ${tournament.name}`);
  const [saved, setMine] = useMyTeam(tournament.id);
  const mine = entries.some((e) => e.id === saved) ? saved : '';

  if (matches.length === 0) {
    return (
      <>
        <h1>対戦表</h1>
        <p>対戦表はまだありません。決まりしだい、ここに表示されます。</p>
        <p>
          {isAdmin
            ? <Link to={`/admin/t/${tournament.id}/schedule`}>対戦表を作る</Link>
            : tournament.status !== 'finished' && <Link to={`/t/${tournament.id}/teams`}>先にメンバーを登録する</Link>}
        </p>
      </>
    );
  }

  const shown = mine ? matches.filter((m) => m.homeEntryId === mine || m.awayEntryId === mine) : matches;
  const next = mine ? shown.find((m) => !m.finished) : undefined;
  const times = [...new Set(shown.map((m) => m.startMin))];
  const finished = matches.filter((m) => m.finished).length;

  return (
    <>
      <div className="section-head">
        <h1>対戦表</h1>
        <p className="muted"><span className="num">{finished}</span> / <span className="num">{matches.length}</span> 試合終了</p>
      </div>
      <Field label="自分のチーム">
        {(p) => (
          <select {...p} value={mine} onChange={(e) => setMine(e.target.value)}>
            <option value="">選択しない（すべての試合を表示）</option>
            {entries.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
        )}
      </Field>
      {next && tournament.status !== 'finished' && (
        <p className="next-match">
          <Icon name="clock" />
          <span>
            次の試合は<strong><span className="num">{formatTime(next.startMin)}</span>、コート<span className="num">{next.court}</span></strong>
            で{nameOf(next.homeEntryId === mine ? next.awayEntryId : next.homeEntryId)}と対戦
          </span>
        </p>
      )}
      {shown.length === 0 && <p>このチームの試合はまだありません。</p>}
      <ol className="timeline">
        {times.map((time) => (
          <li key={time}>
            <h2 className="num">{formatTime(time)}</h2>
            <ul>
              {shown.filter((m) => m.startMin === time).map((m) => (
                <li key={m.id}><MatchRow match={m} detail={detail} nameOf={nameOf} mine={mine} /></li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
    </>
  );
}
