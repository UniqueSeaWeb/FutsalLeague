import { scorerStandings, teamStandings } from '../../../shared/standings';
import { useTitle } from '../hooks';
import { Icon, Marks, Name, Phrased, TeamName } from '../ui';
import { useTournamentContext } from './context';
import { FinishPrompt } from './FinishPrompt';
import { MyTag } from './MyTeam';
import { UnconfirmedMatches } from './UnconfirmedMatches';
import { Winner } from './Winner';

const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');

export function RankingPage() {
  const { detail, mine } = useTournamentContext();
  useTitle(`チームランキング - ${detail.tournament.name}`);
  const rows = teamStandings(detail);
  const final = detail.tournament.status === 'finished';
  const { matches } = detail;
  const allDone = matches.length > 0 && matches.every((m) => m.finished);
  const champions = final ? rows.filter((r) => r.rank === 1) : [];

  return (
    <>
      <div className="section-head">
        <h1 id="team-ranking">チームランキング</h1>
        <p className="muted">{final ? '最終結果' : allDone ? '全試合終了' : '途中経過'}</p>
      </div>
      <FinishPrompt />
      <UnconfirmedMatches />
      {champions.length > 0 && <Winner name={champions.map((r) => r.entry.name).join('、')} />}
      <div className="table-wrap card">
        <table aria-labelledby="team-ranking">
          <thead>
            <tr>
              <th scope="col">順位</th><th scope="col" className="left">チーム</th><th scope="col">ポイント</th>
              <th scope="col">得失点差</th><th scope="col" className="wide left">勝敗</th>
              <th scope="col" className="wide">勝ち点</th><th scope="col" className="wide">試合数</th>
              <th scope="col" className="wide">得点</th><th scope="col" className="wide">失点</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.entry.id} className={`${r.rank === 1 ? 'top' : ''}${r.entry.id === mine ? ' mine' : ''}`}>
                <td className="num rank"><span>{r.rank ?? '-'}</span></td>
                <th scope="row">
                  {r.entry.id === mine && <MyTag />}<TeamName text={r.entry.name} />{r.entry.withdrawn && <span className="muted">（棄権）</span>}
                  <span className="sub narrow"><Marks results={r.results} /><span className="sr-only">{r.won}勝{r.drawn}分{r.lost}敗</span></span>
                </th>
                {/* 狭い画面では、右側の列の代わりに計算の元になる数を小さく添える */}
                <td className="num point">{r.average?.toFixed(2) ?? '-'}{r.played > 0 && <span className="sub narrow">{r.points}÷{r.played}試合</span>}</td>
                <td className="num">{r.played ? signed(r.goalDiff) : '-'}{r.played > 0 && <span className="sub narrow">得{r.goalsFor} 失{r.goalsAgainst}</span>}</td>
                <td className="wide left"><span className="record"><Marks results={r.results} /><span>{r.won}勝{r.drawn}分{r.lost}敗</span></span></td>
                <td className="num wide">{r.points}</td><td className="num wide">{r.played}</td>
                <td className="num wide">{r.goalsFor}</td><td className="num wide">{r.goalsAgainst}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small">
        ○は勝ち、△は引き分け、●は負けで、左から試合順です。ポイントは勝ち点÷試合数です（勝ち3、引き分け1、負け0）。同じ場合は得失点差で決めます。結果が確定した試合だけを集計しています。
      </p>
    </>
  );
}

export function ScorersPage() {
  const { detail, mine } = useTournamentContext();
  useTitle(`個人得点ランキング - ${detail.tournament.name}`);
  const rows = scorerStandings(detail);
  // 同じ得点の人をまとめる
  const groups = [...new Set(rows.map((r) => r.goals))].map((goals) => rows.filter((r) => r.goals === goals));
  return (
    <>
      <h1 id="scorer-ranking"><Phrased text="個人得点ランキング" /></h1>
      {rows.length === 0
        ? <div className="card empty"><Icon name="ball" /><p>試合結果が確定すると、得点した人がここに表示されます。</p></div>
        : (
          <ol className="tally card" aria-labelledby="scorer-ranking">
            {groups.map((group) => (
              <li key={group[0]!.goals}>
                <h2><span>{group[0]!.rank}位</span><span><span className="num">{group[0]!.goals}</span>点</span></h2>
                <ul>
                  {group.map((r) => (
                    <li key={r.member.id} className={r.entry.id === mine ? 'mine' : undefined}>
                      <strong><Name text={r.member.name} /></strong><span><Name text={r.entry.name} /></span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        )}
      <p className="muted small">オウンゴールは含みません。結果が確定した試合だけを集計しています。</p>
    </>
  );
}
