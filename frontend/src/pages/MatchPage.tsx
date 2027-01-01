import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { formatTime } from '../../../shared/date';
import { scoreOf } from '../../../shared/standings';
import type { Goal, Match } from '../../../shared/types';
import { api, errorMessage } from '../api';
import { useTitle } from '../hooks';
import { CourtLines, Dialog, Field, Icon, Name, Notice, useAction, useFeedback } from '../ui';
import { useTournamentContext } from './context';

export function MatchPage() {
  const { matchId } = useParams();
  const { detail, refresh, nameOf, canEditScores, mine } = useTournamentContext();
  const { tournament, members, matches, goals } = detail;
  const match = matches.find((m) => m.id === matchId);
  const [scoring, setScoring] = useState<string | null>(null);
  const { run, pending } = useAction();
  const { confirm } = useFeedback();
  useTitle(match ? `${nameOf(match.homeEntryId)} 対 ${nameOf(match.awayEntryId)}` : '試合');

  const back = <p><Link className="back" to={`/t/${tournament.id}`}><Icon name="back" />対戦表へ戻る</Link></p>;
  if (!match) {
    return <>{back}<h1>試合が見つかりません</h1><p>対戦表が組み直された可能性があります。</p></>;
  }

  const score = scoreOf(match, goals);
  const list = goals.filter((g) => g.matchId === match.id);
  const memberName = new Map(members.map((m) => [m.id, m.name]));
  const scorer = (g: Goal) =>
    g.ownGoal ? 'オウンゴール' : g.memberId ? memberName.get(g.memberId) ?? '不明' : '得点者の記録なし';
  const editable = canEditScores && !match.finished;

  const setFinished = async (finished: boolean) => {
    const ok = await confirm(finished
      ? {
          title: '試合結果を確定しますか',
          body: (
            <>
              <p className="confirm-score">
                <Name text={nameOf(match.homeEntryId)} lines={2} /><span className="num">{score.home}-{score.away}</span><Name text={nameOf(match.awayEntryId)} lines={2} />
              </p>
              <p>確定すると順位と得点ランキングに反映されます。</p>
            </>
          ),
          action: '結果を確定する',
        }
      : {
          title: '確定を取り消しますか',
          body: <p>もう一度確定するまで、この試合は順位と得点ランキングから外れます。</p>,
          action: '確定を取り消す',
        });
    if (!ok) return;
    await run(
      async () => { await api('PUT', `/matches/${match.id}/finished`, { finished }, { retry: true }); await refresh(); },
      finished ? '結果を確定しました' : '確定を取り消しました',
    );
  };
  const removeGoal = async (g: Goal) => {
    const ok = await confirm({
      title: '得点を取り消しますか',
      body: <p>{nameOf(g.entryId)}の得点（{scorer(g)}）を取り消します。</p>,
      action: '得点を取り消す', danger: true,
    });
    if (ok) await run(async () => { await api('DELETE', `/goals/${g.id}`, undefined, { retry: true }); await refresh(); }, '得点を取り消しました');
  };

  const half = (entryId: string, value: number) => {
    const body = (
      <>
        <span className={`half-team${entryId === mine ? ' mine' : ''}`}><Name text={nameOf(entryId)} lines={2} /></span>
        <span className="half-score num">{value}</span>
        {editable && <span className="half-action"><Icon name="plus" />得点を追加</span>}
      </>
    );
    return editable
      ? <button type="button" className="half" disabled={pending} onClick={() => setScoring(entryId)}>{body}</button>
      : <div className="half">{body}</div>;
  };

  return (
    <>
      {back}
      <h1 className="sr-only">{nameOf(match.homeEntryId)} 対 {nameOf(match.awayEntryId)}</h1>
      <p className="match-meta">
        <span className="num">{formatTime(match.startMin)}〜{formatTime(match.startMin + match.durationMin)}</span>
        <span>コート<span className="num">{match.court}</span></span>
        <strong>{match.finished ? '結果確定' : list.length ? '試合中' : '試合前'}</strong>
      </p>
      <p className="sr-only" role="status" aria-atomic="true">{nameOf(match.homeEntryId)} {score.home}点、{nameOf(match.awayEntryId)} {score.away}点</p>
      <div className="court scoreboard">
        <CourtLines />
        {half(match.homeEntryId, score.home)}
        {half(match.awayEntryId, score.away)}
      </div>

      {!canEditScores && !match.finished && (
        <Notice>
          <p>{tournament.status === 'finished' ? '大会が終了したため、得点は入力できません。' : '大会が始まると得点を入力できます。'}</p>
        </Notice>
      )}
      {editable && (
        <section className="confirm-prompt" aria-labelledby="confirm">
          <h2 id="confirm">試合が終わったら、結果を確定してください</h2>
          <p>{list.length ? '確定するまで、この試合は順位と得点ランキングに入りません。' : '0-0で終わったときも確定が必要です。確定するまで順位に入りません。'}</p>
          <button type="button" className={`btn btn-wide ${list.length ? 'btn-dark' : 'btn-plain'}`} disabled={pending} onClick={() => setFinished(true)}>
            <Icon name="check" />試合結果を確定する
          </button>
        </section>
      )}
      {canEditScores && match.finished && (
        <button type="button" className="btn btn-wide" disabled={pending} onClick={() => setFinished(false)}>
          <Icon name="unlock" />確定を取り消して直す
        </button>
      )}

      <section className="stack-tight card" aria-labelledby="goals">
        <h2 id="goals">得点の記録</h2>
        {list.length === 0 && (
          <p className="muted">{editable ? '得点が入ったら、上のチームを押して追加してください。' : '得点はありません。'}</p>
        )}
        {list.length > 0 && (
          <p className="goal-sides" aria-hidden="true"><Name text={nameOf(match.homeEntryId)} /><Name text={nameOf(match.awayEntryId)} /></p>
        )}
        <ol className="goals">
          {list.map((g) => (
            <li key={g.id} className={`goal ${g.entryId === match.homeEntryId ? 'goal-home' : 'goal-away'}`}>
              <span className="sr-only">{nameOf(g.entryId)}</span><strong><Name text={scorer(g)} /></strong>
              {editable && (
                <button type="button" className="btn-icon" disabled={pending} aria-label={`${nameOf(g.entryId)} ${scorer(g)}の得点を取り消す`} onClick={() => removeGoal(g)}>
                  <Icon name="trash" />
                </button>
              )}
            </li>
          ))}
        </ol>
      </section>

      {scoring && <GoalDialog match={match} entryId={scoring} onClose={() => setScoring(null)} />}
    </>
  );
}

function GoalDialog({ match, entryId, onClose }: { match: Match; entryId: string; onClose: () => void }) {
  const { detail, refresh, nameOf } = useTournamentContext();
  const { toast } = useFeedback();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // 開いている間は同じIDを使い、再送しても1点だけ記録されるようにする
  const [goalId] = useState(() => crypto.randomUUID());
  const members = detail.members.filter((m) => m.entryId === entryId);

  const submit = async (action: () => Promise<{ memberId: string | null; ownGoal: boolean }>) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const goal = await action();
      await api('POST', `/matches/${match.id}/goals`, { id: goalId, entryId, ...goal }, { retry: true });
      await refresh();
      toast(`${nameOf(entryId)}に1点を追加しました`);
      onClose();
    } catch (e) {
      setError(errorMessage(e));
      await refresh();
      setBusy(false);
    }
  };
  const record = (memberId: string | null, ownGoal = false) => submit(async () => ({ memberId, ownGoal }));

  return (
    <Dialog title={`${nameOf(entryId)}の得点者`} onClose={onClose}>
      <div className="dialog-body stack">
        {error && <Notice kind="error"><p>{error}</p></Notice>}
        {members.length > 0 && (
          <ul className="scorer-list">
            {members.map((m) => (
              <li key={m.id}><button type="button" className="btn" disabled={busy} onClick={() => record(m.id)}><Name text={m.name} lines={2} /></button></li>
            ))}
          </ul>
        )}
        <form
          className="inline-form"
          onSubmit={(e) => {
            e.preventDefault();
            void submit(async () => {
              const existing = detail.members.find((m) => m.entryId === entryId && m.name === name.trim());
              if (existing) return { memberId: existing.id, ownGoal: false };
              const memberId = crypto.randomUUID();
              await api('POST', `/entries/${entryId}/members`, { id: memberId, name });
              return { memberId, ownGoal: false };
            });
          }}
        >
          <Field label={members.length ? '一覧にいない人' : '得点者の名前'}>
            {(p) => <input {...p} type="text" required maxLength={30} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />}
          </Field>
          <button type="submit" className="btn" disabled={busy}>この人で記録</button>
        </form>
        <div className="other-goals">
          <button type="button" className="btn" disabled={busy} onClick={() => record(null, true)}>相手のオウンゴール</button>
          <button type="button" className="btn" disabled={busy} onClick={() => record(null)}>得点者を記録しない</button>
        </div>
      </div>
    </Dialog>
  );
}
