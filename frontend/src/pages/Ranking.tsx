import { scorerStandings, teamStandings } from '../../../shared/standings';
import { useMyTeam, useTitle } from '../hooks';
import { Icon, Name } from '../ui';
import { useTournamentContext } from './context';
import { UnconfirmedMatches } from './UnconfirmedMatches';

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');

export function RankingPage() {
  const { detail } = useTournamentContext();
  useTitle(`チームランキング - ${detail.tournament.name}`);
  const [mine] = useMyTeam(detail.tournament.id);
  const rows = teamStandings(detail);
  const finished = detail.matches.filter((m) => m.finished).length;
  const final = detail.tournament.status === 'finished';
  // 同順位で4チーム以上が並ぶときは、一部だけを表彰台に載せない
  const top = rows.filter((r) => r.rank !== null && r.rank <= 3);
  const podium = top.length === 3 ? [top[1]!, top[0]!, top[2]!] : [];
  const champions = final ? rows.filter((r) => r.rank === 1) : [];

  return (
    <>
      <div className="section-head">
        <h1 id="team-ranking">チームランキング</h1>
        <p className="muted">{final ? '最終結果' : <><span className="num">{finished}</span> / <span className="num">{detail.matches.length}</span> 試合終了時点</>}</p>
      </div>
      <UnconfirmedMatches />
      {champions.length > 0 && (
        <p className="winner"><Icon name="trophy" /><span>優勝<strong><Name text={champions.map((r) => r.entry.name).join('、')} lines={2} /></strong></span></p>
      )}
      {podium.length > 0 && (
        <div className="podium" aria-hidden="true">
          {podium.map((r) => (
            <div key={r.entry.id} className={`step step-${r.rank}`}>
              <p className="step-name"><Name text={r.entry.name} lines={2} /></p>
              <p className="step-base"><span className="num">{r.rank}</span><span><span className="num">{r.average?.toFixed(2)}</span>pt</span></p>
            </div>
          ))}
        </div>
      )}
      <div className="table-wrap card" role="region" aria-labelledby="team-ranking" tabIndex={0}>
        <table>
          <thead>
            <tr>
              <th scope="col">順位</th><th scope="col" className="left">チーム</th><th scope="col">ポイント</th>
              <th scope="col">得失点差</th><th scope="col">勝ち点</th><th scope="col">試合数</th>
              <th scope="col">勝</th><th scope="col">分</th><th scope="col">敗</th>
              <th scope="col">得点</th><th scope="col">失点</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.entry.id} className={`${r.rank === 1 ? 'top' : ''}${r.entry.id === mine ? ' mine' : ''}`}>
                <td className="num rank">{r.rank ?? '-'}</td>
                <th scope="row"><Name text={r.entry.name} lines={2} />{r.entry.withdrawn && <span className="muted">（棄権）</span>}</th>
                <td className="num point">{r.average?.toFixed(2) ?? '-'}</td>
                <td className="num">{r.played ? signed(r.goalDiff) : '-'}</td>
                <td className="num">{r.points}</td><td className="num">{r.played}</td>
                <td className="num">{r.won}</td><td className="num">{r.drawn}</td><td className="num">{r.lost}</td>
                <td className="num">{r.goalsFor}</td><td className="num">{r.goalsAgainst}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small scroll-hint">表を横に動かすと、試合数や勝敗も見られます。</p>
      <p className="muted small">
        ポイントは勝ち点÷試合数です（勝ち3、引き分け1、負け0）。同じ場合は得失点差で決めます。結果が確定した試合だけを集計しています。
      </p>
    </>
  );
}

export function ScorersPage() {
  const { detail } = useTournamentContext();
  useTitle(`個人得点ランキング - ${detail.tournament.name}`);
  const [mine] = useMyTeam(detail.tournament.id);
  const rows = scorerStandings(detail);
  return (
    <>
      <h1 id="scorer-ranking">個人得点ランキング</h1>
      {rows.length === 0
        ? <div className="card empty"><Icon name="ball" /><p>試合結果が確定すると、得点した人がここに表示されます。</p></div>
        : (
          <div className="table-wrap card" role="region" aria-labelledby="scorer-ranking" tabIndex={0}>
            <table className="scorers">
              <thead><tr><th scope="col">順位</th><th scope="col" className="left">名前とチーム</th><th scope="col">得点</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.member.id} className={`${r.rank === 1 ? 'top' : ''}${r.entry.id === mine ? ' mine' : ''}`}>
                    <td className="num rank">{r.rank}</td>
                    <th scope="row"><Name text={r.member.name} /><span className="scorer-team"><Name text={r.entry.name} /></span></th>
                    <td className="num point">{r.goals}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      <p className="muted small">オウンゴールは含みません。結果が確定した試合だけを集計しています。</p>
    </>
  );
}
