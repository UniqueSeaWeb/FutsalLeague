import { useState } from 'react';
import { Link } from 'react-router';
import { formatTime } from '../../../shared/date';
import { teamStandings } from '../../../shared/standings';
import { Dialog, Icon, Marks, Name, useFeedback, TeamName } from '../ui';
import { CourtName } from './CourtName';
import { useTournamentContext } from './context';

export const MyTag = () => <span className="my-tag">マイチーム</span>;

/** 対戦表の上に置く、マイチームの登録と成績・次の試合 */
export function MyTeamCard() {
  const { detail, mine, nameOf, later, askLater } = useTournamentContext();
  const { toast } = useFeedback();
  const { tournament, matches, goals } = detail;
  const [choosing, setChoosing] = useState(false);
  const dialog = choosing && <MyTeamDialog onClose={() => setChoosing(false)} />;

  // すべての試合が終わると次の試合もないので、登録を勧めない
  if (!mine && (later || matches.every((m) => m.finished))) return null;
  if (!mine) {
    return (
      <section className="my-team my-team-empty" aria-labelledby="my-team">
        <div>
          <h2 id="my-team">マイチームを登録しましょう</h2>
          <p>次の試合と順位がここに出て、対戦表や順位表で目立つようになります。</p>
        </div>
        <div className="my-team-actions">
          <button type="button" className="btn btn-primary" onClick={() => setChoosing(true)}>マイチームを登録する</button>
          <button type="button" className="btn btn-text" onClick={() => { askLater(); toast('「チーム」の画面から、いつでも登録できます', 'info'); }}>今はしない</button>
        </div>
        {dialog}
      </section>
    );
  }

  const row = teamStandings(detail).find((r) => r.entry.id === mine);
  // 得点が入っている試合は、確定を忘れていても「次の試合」にはしない
  const next = tournament.status === 'finished' ? undefined : matches.find((m) =>
    (m.homeEntryId === mine || m.awayEntryId === mine) && !m.finished && !goals.some((g) => g.matchId === m.id));
  return (
    <section className="my-team" aria-labelledby="my-team">
      <div className="my-team-head">
        <MyTag />
        <button type="button" className="btn btn-text" onClick={() => setChoosing(true)}>変更する</button>
      </div>
      <div className="my-team-main">
        {row?.rank && <p className="my-team-rank"><span className="num">{row.rank}</span>位</p>}
        <div>
          <h2 id="my-team"><TeamName text={nameOf(mine)} /></h2>
          <p className="record">
            {row?.rank
              ? <><Marks results={row.results} /><span>{row.won}勝{row.drawn}分{row.lost}敗</span><span><span className="num">{row.average?.toFixed(2)}</span>pt</span></>
              : 'まだ確定した試合がありません'}
          </p>
        </div>
      </div>
      {next && (
        <Link className="next-match" to={`/t/${tournament.id}/matches/${next.id}`}>
          <span className="row-main">
            <span>次の試合　<CourtName court={next.court} /></span>
            <span className="next-time num">{formatTime(next.startMin)}<span>〜{formatTime(next.startMin + next.durationMin)}</span></span>
            <span className="opponent"><span>対</span><Name text={nameOf(next.homeEntryId === mine ? next.awayEntryId : next.homeEntryId)} /></span>
          </span>
          <Icon name="next" />
        </Link>
      )}
      {dialog}
    </section>
  );
}

function MyTeamDialog({ onClose }: { onClose: () => void }) {
  const { detail, mine, setMine } = useTournamentContext();
  const { toast } = useFeedback();
  const choose = (id: string, message: string) => { setMine(id); toast(message, id ? 'success' : 'info'); onClose(); };
  return (
    <Dialog title="マイチームを選ぶ" onClose={onClose}>
      <div className="dialog-body stack-tight">
        <p className="muted small">この端末だけに保存されます。次の大会に同じ名前のチームがあれば、自動で選ばれます。</p>
        <ul className="choice-list">
          {detail.entries.map((e) => (
            <li key={e.id}>
              <button type="button" className="btn btn-wide" aria-pressed={e.id === mine} onClick={() => choose(e.id, 'マイチームに登録しました')}>
                <Name text={e.name} />{e.id === mine && <Icon name="check" />}
              </button>
            </li>
          ))}
        </ul>
      </div>
      {mine && (
        <div className="actions">
          <button type="button" className="btn btn-danger" onClick={() => choose('', 'マイチームの登録を解除しました')}>登録を解除する</button>
          <button type="button" className="btn" onClick={onClose}>やめる</button>
        </div>
      )}
    </Dialog>
  );
}
