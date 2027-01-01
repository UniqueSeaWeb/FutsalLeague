import { Link } from 'react-router';
import { formatTime, isPast } from '../../../shared/date';
import { useMyTeam, useNow } from '../hooks';
import { Icon, Name } from '../ui';
import { useTournamentContext } from './context';

const SHOWN = 3;

/** 終了予定を過ぎても結果が確定していない試合を知らせる。自分のチームを選んでいれば、その試合だけにする */
export function UnconfirmedMatches() {
  const { detail, nameOf } = useTournamentContext();
  const { tournament, matches } = detail;
  const [mine] = useMyTeam(tournament.id);
  const now = useNow();
  if (tournament.status !== 'active') return null;

  const late = matches.filter((m) => !m.finished && isPast(tournament.heldOn, m.startMin + m.durationMin, now));
  const own = late.filter((m) => m.homeEntryId === mine || m.awayEntryId === mine);
  const list = detail.entries.some((e) => e.id === mine) ? own : late;
  if (list.length === 0) return null;

  return (
    <section className="unconfirmed" aria-labelledby="unconfirmed">
      <h2 id="unconfirmed"><Icon name="alert" />試合結果を確定してください</h2>
      <p>終了予定を過ぎた{list.length}試合が未確定で、順位に入っていません。</p>
      <ul>
        {list.slice(0, SHOWN).map((m) => (
          <li key={m.id}>
            <Link to={`/t/${tournament.id}/matches/${m.id}`}>
              <span className="num">{formatTime(m.startMin)}</span>
              <span className="row-main">
                <Name text={nameOf(m.homeEntryId)} />
                <span className="opponent"><span>対</span><Name text={nameOf(m.awayEntryId)} /></span>
              </span>
              <Icon name="next" />
            </Link>
          </li>
        ))}
      </ul>
      {list.length > SHOWN && <p>ほかに{list.length - SHOWN}試合あります。</p>}
    </section>
  );
}
