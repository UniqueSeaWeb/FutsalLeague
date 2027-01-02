import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { dateText, formatTime, parseTime, toTimeValue } from '../../../shared/date';
import { createPlan, findConflicts, type Plan } from '../../../shared/schedule';
import { scoreOf } from '../../../shared/standings';
import type { Match, MatchInput, ScheduleInput, Tournament } from '../../../shared/types';
import { api, errorMessage } from '../api';
import { useTitle } from '../hooks';
import { Dialog, Field, Icon, Name, Notice, useAction, useFeedback, TeamName, type ToastKind } from '../ui';
import { CourtName } from './CourtName';
import { useTournamentContext } from './context';

/** 空欄は「自動」 */
const optional = (v: string) => (v === '' ? undefined : Number(v));

/** 途中から組み直すときの開始時刻の初期値。当日（開催日が未定なら開催中）は次の5分刻み、それ以外は最初の未実施の試合 */
function defaultRestart({ heldOn, status, startMin }: Tournament, pendingMatches: Match[]): number {
  const now = new Date();
  if (heldOn ? heldOn === dateText(now) : status === 'active') return Math.min(23 * 60, Math.ceil((now.getHours() * 60 + now.getMinutes() + 5) / 5) * 5);
  return pendingMatches[0]?.startMin ?? startMin;
}

/** 対戦表の編集。対戦表がまだないときは、保存後も編集を続けられるよう onEdit で編集中にする */
export function AdminSchedule({ onEdit, onClose }: { onEdit: () => void; onClose: () => void }) {
  const { detail, refresh, nameOf } = useTournamentContext();
  const { tournament, entries, matches, goals } = detail;
  useTitle(`対戦表の作成 - ${tournament.name}`);
  const { run, pending } = useAction();
  const { confirm, toast } = useFeedback();

  const recorded = (m: Match) => m.finished || goals.some((g) => g.matchId === m.id);
  const hasRecords = matches.some(recorded);
  const remaining = matches.filter((m) => !recorded(m)).length;
  // 終わった試合しかないときは、組み直す対象がない
  const canRebuild = matches.length === 0 || remaining > 0;
  const active = entries.filter((e) => !e.withdrawn);

  const [open, setOpen] = useState(matches.length === 0);
  const [resumeChoice, setResume] = useState(false);
  // 記録のある試合ができたら、最初からの作り直しは選べない
  const resume = hasRecords || resumeChoice;
  const [start, setStart] = useState(toTimeValue(tournament.startMin));
  const [restart, setRestart] = useState(() => toTimeValue(defaultRestart(tournament, matches.filter((m) => !recorded(m)))));
  const [end, setEnd] = useState(toTimeValue(tournament.endMin));
  const [unused, setUnused] = useState<string[]>([]); // 組み直しで使わないコート
  const courts = tournament.courtNames.flatMap((n, i) => (unused.includes(n) ? [] : i + 1));
  const [matchMin, setMatchMin] = useState('');
  const [interval, setInterval] = useState('');
  const [games, setGames] = useState('');
  const [draft, setDraft] = useState<{ plan: Plan; kept: Match[]; keepBefore: number | null; seed: number } | null>(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<Match | 'new' | null>(null);

  // 案はボタンより下に出るので、組んだら見出しまで送る
  const draftHead = useRef<HTMLHeadingElement>(null);
  const hasDraft = draft !== null;
  useEffect(() => {
    if (!hasDraft) return;
    draftHead.current?.focus({ preventScroll: true });
    draftHead.current?.scrollIntoView({ block: 'start' });
  }, [hasDraft]);

  const conflicts = useMemo(() => findConflicts(matches), [matches]);

  const generate = (seed: number) => {
    const from = parseTime(resume ? restart : start);
    const to = parseTime(end);
    if (from === null || to === null) return;
    if (!courts.length) { setDraft(null); setError('使うコートを1つ以上選んでください。'); return; }
    const keepBefore = resume ? from : null;
    const kept = matches.filter((m) => recorded(m) || (keepBefore !== null && m.startMin < keepBefore));
    // 終わった試合など、残す試合とは重ねず、その終了後から組む
    const begin = Math.max(from, ...kept.map((m) => m.startMin + m.durationMin));
    const result = createPlan({
      entryIds: active.map((e) => e.id), history: kept, startMin: begin, endMin: to, courts: courts.length,
      matchMinutes: optional(matchMin), intervalMinutes: optional(interval), gamesPerTeam: optional(games), seed,
    });
    if (!result.ok) { setDraft(null); setError(begin > from ? `残す試合が${formatTime(begin)}まであります。${result.reason}` : result.reason); return; }
    setError(begin > from ? `残す試合が${formatTime(begin)}まであるため、${formatTime(begin)}から組みました。` : '');
    const planned = result.plan.matches.map((m) => ({ ...m, court: courts[m.court - 1]! }));
    setDraft({ plan: { ...result.plan, matches: planned }, kept, keepBefore, seed });
  };

  const save = async () => {
    if (!draft) return;
    const replaced = matches.length - draft.kept.length;
    if (replaced > 0) {
      const ok = await confirm({
        title: '対戦表を置き換えますか',
        body: <p>これまでの対戦表のうち{replaced}試合を、新しい{draft.plan.matches.length}試合に置き換えます。{draft.kept.length > 0 && `${draft.kept.length}試合はそのまま残ります。`}</p>,
        action: '置き換える',
      });
      if (!ok) return;
    }
    const body: ScheduleInput = {
      startMin: draft.keepBefore === null ? parseTime(start)! : tournament.startMin,
      endMin: parseTime(end)!,
      matchMinutes: draft.plan.matchMinutes,
      intervalMinutes: draft.plan.intervalMinutes,
      matches: draft.plan.matches,
      keepBefore: draft.keepBefore,
      keptMatchIds: draft.kept.map((m) => m.id),
    };
    onEdit();
    const ok = await run(async () => {
      try { await api('PUT', `/admin/tournaments/${tournament.id}/schedule`, body); } finally { await refresh(); }
    }, '対戦表を保存しました');
    if (ok) { setDraft(null); setOpen(false); window.scrollTo(0, 0); }
  };

  const removeRemaining = async () => {
    const ok = await confirm({
      title: '残りの試合を削除しますか',
      body: <p>まだ始まっていない{remaining}試合を対戦表から削除します。得点の記録がある{matches.length - remaining}試合はそのまま残ります。</p>,
      action: `${remaining}試合を削除する`, danger: true,
    });
    if (!ok) return;
    const { startMin, endMin, matchMinutes, intervalMinutes } = tournament;
    const body: ScheduleInput = {
      startMin, endMin, matchMinutes, intervalMinutes,
      matches: [], keepBefore: null, keptMatchIds: matches.filter(recorded).map((m) => m.id),
    };
    await run(async () => {
      try { await api('PUT', `/admin/tournaments/${tournament.id}/schedule`, body); } finally { await refresh(); }
    }, '残りの試合を削除しました', 'info');
  };

  if (active.length < 2) {
    return (
      <>
        <h1>対戦表</h1>
        <p>対戦表を作るには、参加チームが2チーム以上必要です。</p>
        <p><Link className="btn btn-primary" to={`/t/${tournament.id}/teams`}>チームを追加する</Link></p>
      </>
    );
  }

  return (
    <>
      <div className="section-head">
        <h1>対戦表の編集</h1>
        {matches.length > 0 && <button type="button" className="btn" onClick={onClose}><Icon name="check" />編集を終える</button>}
      </div>

      {!canRebuild && <Notice><p>すべての試合に得点か結果の記録があるため、自動では組み直せません。試合を増やすときは「試合を追加する」を使ってください。</p></Notice>}
      {!(open && canRebuild) && (
        <div className="button-row">
          {canRebuild && <button type="button" className="btn btn-primary" onClick={() => setOpen(true)}><Icon name="shuffle" />自動で組み直す</button>}
          <button type="button" className="btn" onClick={() => setEditing('new')}><Icon name="plus" />試合を追加する</button>
          {hasRecords && remaining > 0 && <button type="button" className="btn btn-danger" disabled={pending} onClick={removeRemaining}><Icon name="trash" />残りの試合を削除する</button>}
        </div>
      )}

      {open && canRebuild && (
        <section className="card stack" aria-labelledby="auto">
          <h2 id="auto">自動で組む</h2>
          <form className="stack" onSubmit={(e) => { e.preventDefault(); generate(1); }} onChange={() => setDraft(null)}>
            {matches.length > 0 && !hasRecords && (
              <fieldset className="radios">
                <legend>組み直す範囲</legend>
                <label><input type="radio" name="range" checked={resume} onChange={() => setResume(true)} /><span>途中から組み直す<span className="muted">指定した時刻より前の試合は残します</span></span></label>
                <label><input type="radio" name="range" checked={!resume} onChange={() => setResume(false)} /><span>最初から作り直す<span className="muted">すべての試合を作り直します</span></span></label>
              </fieldset>
            )}
            {hasRecords && <p>得点や結果の記録がある試合と、指定した時刻より前の試合は残します。新しい試合は、残す試合が終わったあとに組みます。</p>}
            <div className="form-grid form-grid-3">
              {resume
                ? <Field label="組み直しの開始">{(p) => <input {...p} type="time" required value={restart} onChange={(e) => setRestart(e.target.value)} />}</Field>
                : <Field label="開始時間">{(p) => <input {...p} type="time" required value={start} onChange={(e) => setStart(e.target.value)} />}</Field>}
              <Field label="終了時間">{(p) => <input {...p} type="time" required value={end} onChange={(e) => setEnd(e.target.value)} />}</Field>
              <Field label="試合時間（分）">{(p) => <input {...p} type="number" inputMode="numeric" min={3} max={120} placeholder="自動" value={matchMin} onChange={(e) => setMatchMin(e.target.value)} />}</Field>
              <Field label="インターバル（分）">{(p) => <input {...p} type="number" inputMode="numeric" min={0} max={120} placeholder="自動" value={interval} onChange={(e) => setInterval(e.target.value)} />}</Field>
              <Field label="1チームの試合数">{(p) => <input {...p} type="number" inputMode="numeric" min={1} max={30} placeholder="自動" value={games} onChange={(e) => setGames(e.target.value)} />}</Field>
            </div>
            <fieldset className="chips">
              <legend>使うコート（{courts.length}面）</legend>
              {tournament.courtNames.map((n) => {
                const use = !unused.includes(n);
                return (
                  <label key={n} className="chip">
                    <input type="checkbox" checked={use} onChange={() => setUnused(use ? [...unused, n] : unused.filter((v) => v !== n))} />
                    <span><Icon name={use ? 'check' : 'plus'} /><Name text={n} /></span>
                  </label>
                );
              })}
            </fieldset>
            <p className="muted small">コートの追加・削除と名前の変更は、<Link to={`/t/${tournament.id}/manage`}>「管理」の画面</Link>でできます。</p>
            <p className="muted small">空欄の項目は、終了時間まで全コートをなるべく使い、3試合続けて出るチームがないように自動で決めます。1チームの試合数には1試合の差が出ることがあり、時間が余るときは同じ相手ともう一度対戦します。</p>
            {error && <Notice kind={draft ? 'warn' : 'error'}><p>{error}</p></Notice>}
            <div className="button-row">
              <button type="submit" className={draft ? 'btn' : 'btn btn-primary'}><Icon name="shuffle" />対戦表を組む</button>
              {matches.length > 0 && <button type="button" className="btn" onClick={() => { setOpen(false); setDraft(null); setError(''); }}>やめる</button>}
            </div>
          </form>

          {draft && (
            <section className="draft stack" aria-labelledby="draft">
              <h3 id="draft" ref={draftHead} tabIndex={-1}>対戦表の案</h3>
              <dl className="facts">
                <div><dt>試合時間</dt><dd><span className="num">{draft.plan.matchMinutes}</span>分</dd></div>
                <div><dt>インターバル</dt><dd><span className="num">{draft.plan.intervalMinutes}</span>分</dd></div>
                <div><dt>1チームの試合数</dt><dd><span className="num">{draft.plan.minGames === draft.plan.maxGames ? draft.plan.minGames : `${draft.plan.minGames}〜${draft.plan.maxGames}`}</span>試合</dd></div>
                <div><dt>最終試合の終了</dt><dd className="num">{formatTime(draft.plan.endMin)}</dd></div>
                <div><dt>1チームの最大連戦数</dt><dd>{draft.plan.longestRun > 1 ? <><span className="num">{draft.plan.longestRun}</span>試合</> : 'なし'}</dd></div>
              </dl>
              {draft.plan.longestRun > 2 && <p className="muted small">この条件では、3試合以上続けて出るチームがあります。1チームの試合数を減らすか、終了時間を延ばすと、減らせることがあります。</p>}
              <DraftList matches={draft.plan.matches} nameOf={nameOf} />
              <div className="submit-bar button-row">
                <button type="button" className="btn btn-primary" disabled={pending} onClick={save}>この対戦表を保存する</button>
                <button type="button" className="btn" disabled={pending} onClick={() => { generate(draft.seed + 1); toast('別の組み合わせに変えました'); }}><Icon name="shuffle" />別の組み合わせにする</button>
              </div>
              <p className="muted small">保存したあと、1試合ずつ手直しできます。</p>
            </section>
          )}
        </section>
      )}

      {matches.length > 0 && !draft && (
        <section className="stack" aria-labelledby="current">
          <h2 id="current">現在の対戦表</h2>
          {conflicts.size > 0 && <Notice kind="warn"><p>時間が重なっている試合が{conflicts.size}試合あります。印の付いた試合を直してください。</p></Notice>}
          <ShiftForm disabled={pending || matches.every(recorded)} onShift={(minutes) => run(async () => {
            await api('POST', `/admin/tournaments/${tournament.id}/shift`, { minutes });
            await refresh();
          }, `これからの試合を${Math.abs(minutes)}分${minutes > 0 ? '遅らせました' : '早めました'}`)} />
          <ul className="rows rows-2 card">
            {matches.map((m) => {
              const score = scoreOf(m, goals);
              const c = conflicts.get(m.id);
              return (
                <li key={m.id} className={`row edit-row${c ? ' has-conflict' : ''}`}>
                  <span className="edit-meta">
                    <span className="num">{formatTime(m.startMin)}〜{formatTime(m.startMin + m.durationMin)}</span>
                    <span><CourtName court={m.court} /></span>
                    {m.finished && <span>確定</span>}
                  </span>
                  <strong className="edit-teams">
                    <TeamName text={nameOf(m.homeEntryId)} />
                    {recorded(m) ? <span className="num">{score.home}<span className="dash">-</span>{score.away}</span> : <span className="versus">対</span>}
                    <TeamName text={nameOf(m.awayEntryId)} />
                  </strong>
                  {c && <span className="conflict"><Icon name="alert" />{[c.team && '同じチームの試合', c.court && '同じコートの試合'].filter(Boolean).join('と')}が重なっています</span>}
                  <button type="button" className="btn-icon" aria-label={`${formatTime(m.startMin)} ${nameOf(m.homeEntryId)} 対 ${nameOf(m.awayEntryId)}を編集`} onClick={() => setEditing(m)}><Icon name="pencil" /></button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {editing && <MatchDialog match={editing === 'new' ? null : editing} recorded={editing !== 'new' && recorded(editing)} onClose={() => setEditing(null)} />}
    </>
  );
}

function DraftList({ matches, nameOf }: { matches: MatchInput[]; nameOf: (id: string) => string }) {
  const times = [...new Set(matches.map((m) => m.startMin))];
  return (
    <ol className="timeline timeline-compact">
      {times.map((t) => (
        <li key={t}>
          <h4 className="num">{formatTime(t)}<span className="until">〜{formatTime(t + matches.find((m) => m.startMin === t)!.durationMin)}</span></h4>
          <ul>
            {matches.filter((m) => m.startMin === t).map((m) => (
              <li key={m.court} className="draft-match"><span className="muted"><CourtName court={m.court} /></span><span className="draft-teams"><Name text={nameOf(m.homeEntryId)} /> <span className="versus">対</span> <Name text={nameOf(m.awayEntryId)} /></span></li>
            ))}
          </ul>
        </li>
      ))}
    </ol>
  );
}

function ShiftForm({ disabled, onShift }: { disabled: boolean; onShift: (minutes: number) => Promise<unknown> }) {
  const [minutes, setMinutes] = useState('5');
  const value = Number(minutes);
  const valid = Number.isInteger(value) && value >= 1 && value <= 180;
  return (
    <form className="inline-form shift-form card" onSubmit={(e) => { e.preventDefault(); void onShift(value); }}>
      <Field label="これからの試合をずらす（分）">
        {(p) => <input {...p} type="number" inputMode="numeric" required min={1} max={180} value={minutes} onChange={(e) => setMinutes(e.target.value)} />}
      </Field>
      <div className="buttons">
        <button type="submit" className="btn" disabled={disabled}>遅らせる</button>
        <button type="button" className="btn" disabled={disabled || !valid} onClick={() => onShift(-value)}>早める</button>
      </div>
    </form>
  );
}

function MatchDialog({ match, recorded, onClose }: { match: Match | null; recorded: boolean; onClose: () => void }) {
  const { detail, refresh } = useTournamentContext();
  const { tournament, entries, matches } = detail;
  const { toast, confirm } = useFeedback();
  const last = matches.at(-1);
  const [home, setHome] = useState(match?.homeEntryId ?? '');
  const [away, setAway] = useState(match?.awayEntryId ?? '');
  const [time, setTime] = useState(toTimeValue(
    match?.startMin ?? (last ? Math.min(23 * 60, last.startMin + last.durationMin + tournament.intervalMinutes) : tournament.startMin)));
  const [duration, setDuration] = useState(String(match?.durationMin ?? tournament.matchMinutes));
  const [court, setCourt] = useState(String(match?.court ?? 1));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const start = parseTime(time);
  const input = start !== null && home && away && home !== away
    ? { court: Number(court), startMin: start, durationMin: Number(duration), homeEntryId: home, awayEntryId: away } : null;
  const id = match?.id ?? 'new';
  const conflict = input && findConflicts([...matches.filter((m) => m.id !== id), { ...input, id }]).get(id);

  const submit = async (action: () => Promise<unknown>, message: string, kind?: ToastKind) => {
    setBusy(true);
    setError('');
    try { await action(); await refresh(); toast(message, kind); onClose(); } catch (e) { setError(errorMessage(e)); setBusy(false); }
  };
  const remove = async () => {
    const ok = await confirm({
      title: '試合を削除しますか', body: <p>{recorded ? 'この試合の得点の記録も消えます。元に戻せません。' : '対戦表からこの試合を削除します。'}</p>,
      action: '試合を削除する', danger: true,
    });
    if (ok) await submit(() => api('DELETE', `/admin/matches/${match!.id}`), '試合を削除しました', 'info');
  };
  const teamSelect = (label: string, value: string, set: (v: string) => void) => (
    <Field label={label}>
      {(p) => (
        <select {...p} required disabled={recorded} value={value} onChange={(e) => set(e.target.value)}>
          <option value="">選んでください</option>
          {entries.filter((e) => !e.withdrawn || e.id === value).map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
        </select>
      )}
    </Field>
  );

  return (
    <Dialog title={match ? '試合を編集' : '試合を追加'} onClose={onClose}>
      <form onSubmit={(e) => {
        e.preventDefault();
        if (busy) return;
        if (!input) { setError('対戦するチームには別々のチームを選んでください。'); return; }
        void submit(
          () => match ? api('PATCH', `/admin/matches/${match.id}`, input) : api('POST', `/admin/tournaments/${tournament.id}/matches`, input),
          match ? '試合を変更しました' : '試合を追加しました');
      }}>
        <div className="dialog-body stack">
          {error && <Notice kind="error"><p>{error}</p></Notice>}
          <div className="form-grid">{teamSelect('チーム1', home, setHome)}{teamSelect('チーム2', away, setAway)}</div>
          {recorded && <p className="muted small">得点の記録があるため、対戦チームは変更できません。</p>}
          <div className="form-grid form-grid-3">
            <Field label="開始時間">{(p) => <input {...p} type="time" required value={time} onChange={(e) => setTime(e.target.value)} />}</Field>
            <Field label="試合時間（分）">{(p) => <input {...p} type="number" inputMode="numeric" required min={1} max={120} value={duration} onChange={(e) => setDuration(e.target.value)} />}</Field>
            <Field label="コート">{(p) => (
              <select {...p} value={court} onChange={(e) => setCourt(e.target.value)}>
                {tournament.courtNames.map((n, i) => <option key={n} value={i + 1}>{n}</option>)}
              </select>
            )}</Field>
          </div>
          {conflict && <Notice kind="warn"><p>この時間は、{[conflict.team && '同じチームの試合', conflict.court && '同じコートの試合'].filter(Boolean).join('と')}が重なっています。</p></Notice>}
        </div>
        <div className="actions">
          {match && <button type="button" className="btn btn-danger" disabled={busy} onClick={remove}>削除する</button>}
          <button type="button" className="btn" onClick={onClose}>やめる</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>保存する</button>
        </div>
      </form>
    </Dialog>
  );
}
