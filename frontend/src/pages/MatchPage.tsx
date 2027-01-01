import { useState } from 'react';
import { useParams } from 'react-router';
import { formatTime } from '../../../shared/date';
import { scoreOf } from '../../../shared/standings';
import type { Goal, Match } from '../../../shared/types';
import { api, errorMessage } from '../api';
import { useTitle } from '../hooks';
import { BackLink, CourtLines, Dialog, Field, Icon, Name, Notice, TeamName, useAction, useFeedback } from '../ui';
import { CourtName } from './CourtName';
import { useTournamentContext } from './context';

export function MatchPage() {
  const { matchId } = useParams();
  const { detail, refresh, nameOf, canEditScores, mine } = useTournamentContext();
  const { tournament, members, matches, goals } = detail;
  const match = matches.find((m) => m.id === matchId);
  const [scoring, setScoring] = useState<{ entryId: string; goal?: Goal } | null>(null);
  const { run, pending } = useAction();
  const { confirm } = useFeedback();
  useTitle(match ? `${nameOf(match.homeEntryId)} 対 ${nameOf(match.awayEntryId)}` : '試合');

  const back = <BackLink to={`/t/${tournament.id}`}>対戦表へ戻る</BackLink>;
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
      finished ? '結果を確定しました' : '確定を取り消しました', finished ? 'success' : 'info',
    );
  };
  const removeGoal = async (g: Goal) => {
    setScoring(null);
    const ok = await confirm({
      title: '得点を取り消しますか',
      body: <p>{nameOf(g.entryId)}の得点（{scorer(g)}）を取り消します。</p>,
      action: '得点を取り消す', danger: true,
    });
    if (ok) await run(async () => { await api('DELETE', `/goals/${g.id}`, undefined, { retry: true }); await refresh(); }, '得点を取り消しました', 'info');
  };

  const half = (entryId: string, value: number) => {
    const body = (
      <>
        <span className={`half-team${entryId === mine ? ' mine' : ''}`}><TeamName text={nameOf(entryId)} /></span>
        <span className="half-score num">{value}</span>
        {editable && <span className="half-action"><Icon name="plus" />得点を追加</span>}
      </>
    );
    return editable
      ? <button type="button" className="half" disabled={pending} onClick={() => setScoring({ entryId })}>{body}</button>
      : <div className="half">{body}</div>;
  };

  return (
    <>
      {back}
      <h1 className="sr-only">{nameOf(match.homeEntryId)} 対 {nameOf(match.awayEntryId)}</h1>
      <p className="match-meta">
        <span className="num">{formatTime(match.startMin)}〜{formatTime(match.startMin + match.durationMin)}</span>
        <span><CourtName court={match.court} /></span>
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
          <button type="button" className={`btn btn-wide${list.length ? ' btn-plus' : ''}`} disabled={pending} onClick={() => setFinished(true)}>
            {list.length ? <>試合結果を確定する<Icon name="arrow" /></> : <><Icon name="check" />試合結果を確定する</>}
          </button>
        </section>
      )}
      {canEditScores && match.finished && (
        <button type="button" className="btn btn-text" disabled={pending} onClick={() => setFinished(false)}>
          <Icon name="unlock" />確定を取り消して直す
        </button>
      )}

      <section className="stack-tight card" aria-labelledby="goals">
        <h2 id="goals">得点の記録</h2>
        {editable && list.length > 0 && <p className="muted">押すと変更や取り消しができます。</p>}
        {list.length === 0 && (
          <p className="muted">{editable ? '得点が入ったら、上のチームを押して追加してください。' : '得点はありません。'}</p>
        )}
        {list.length > 0 && (
          <div className="goal-lists">
            {[match.homeEntryId, match.awayEntryId].map((entryId) => (
              <div key={entryId}>
                <h3><TeamName text={nameOf(entryId)} /></h3>
                <ol>
                  {list.filter((g) => g.entryId === entryId).map((g) => {
                    const row = <Name text={scorer(g)} lines={2} />;
                    return (
                      <li key={g.id}>
                        {editable ? (
                          <button type="button" className="goal" disabled={pending} onClick={() => setScoring({ entryId, goal: g })}>
                            {row}<span className="sr-only">を変更する</span><Icon name="pencil" />
                          </button>
                        ) : <div className="goal">{row}</div>}
                      </li>
                    );
                  })}
                </ol>
              </div>
            ))}
          </div>
        )}
      </section>

      {scoring && <GoalDialog match={match} {...scoring} onRemove={removeGoal} onClose={() => setScoring(null)} />}
    </>
  );
}

/** 得点の追加。goal を渡すと、その得点者の変更と取り消しになる */
function GoalDialog({ match, entryId, goal, onRemove, onClose }: {
  match: Match; entryId: string; goal?: Goal; onRemove: (goal: Goal) => void; onClose: () => void;
}) {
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
      const scorer = await action();
      if (goal) await api('PUT', `/goals/${goal.id}/scorer`, scorer, { retry: true });
      else await api('POST', `/matches/${match.id}/goals`, { id: goalId, entryId, ...scorer }, { retry: true });
      await refresh();
      toast(goal ? '得点者を変更しました' : `${nameOf(entryId)}に1点を追加しました`);
      onClose();
    } catch (e) {
      setError(errorMessage(e));
      await refresh();
      setBusy(false);
    }
  };
  const record = (memberId: string | null, ownGoal = false) => submit(async () => ({ memberId, ownGoal }));

  return (
    <Dialog title={`${nameOf(entryId)}の得点者${goal ? 'を変更' : ''}`} onClose={onClose}>
      <div className="dialog-body stack">
        {error && <Notice kind="error"><p>{error}</p></Notice>}
        {members.length > 0 && (
          <ul className="scorer-list">
            {members.map((m) => (
              <li key={m.id}><button type="button" className="btn" disabled={busy} aria-pressed={goal && goal.memberId === m.id} onClick={() => record(m.id)}><TeamName text={m.name} /></button></li>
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
          <button type="submit" className="btn" disabled={busy}>この人{goal ? 'に変更' : 'で記録'}</button>
        </form>
        <div className="other-goals">
          <button type="button" className="btn" disabled={busy} aria-pressed={goal?.ownGoal} onClick={() => record(null, true)}><Name text="相手のオウンゴール" lines={2} /></button>
          <button type="button" className="btn" disabled={busy} aria-pressed={goal && !goal.ownGoal && !goal.memberId} onClick={() => record(null)}><Name text="得点者を記録しない" lines={2} /></button>
        </div>
        {goal && <button type="button" className="btn btn-danger" disabled={busy} onClick={() => onRemove(goal)}><Icon name="trash" />この得点を取り消す</button>}
      </div>
    </Dialog>
  );
}
