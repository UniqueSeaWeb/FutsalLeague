import { useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { api } from '../api';
import { useLoad, useTitle } from '../hooks';
import { DateField, Field, Icon, Name, useAction } from '../ui';
import { CourtFields, duplicateCourt } from './Courts';

export interface Picked { teams: string[]; typed: string }
const clean = (name: string) => name.replace(/\s+/g, ' ').trim();
/** 「加える」を押し忘れて入力欄に残っている名前も含めた、追加するチーム */
export const pickedTeams = ({ teams, typed }: Picked) => [...new Set([...teams, clean(typed)])].filter(Boolean);

/** 過去のチームから選ぶ、または新しい名前を入力して、追加するチームを決める */
/** onSubmit を渡すと、入力した名前を一覧にためず、そのまま送る */
export function TeamPicker({ value, onChange, exclude = [], error = '', onError, onSubmit }: {
  value: Picked; onChange: (next: Picked) => void; exclude?: string[]; error?: string; onError: (message: string) => void; onSubmit?: () => void;
}) {
  const { teams, typed } = value;
  const { data } = useLoad<{ name: string }[]>('/admin/past-teams');
  const past = (data ?? []).map((t) => t.name).filter((n) => !exclude.includes(n));
  const added = teams.filter((n) => !past.includes(n));
  const toggle = (n: string) => {
    onError('');
    onChange({ typed, teams: teams.includes(n) ? teams.filter((v) => v !== n) : [...teams, n] });
  };

  return (
    <div className="stack">
      {past.length > 0 && (
        <fieldset className="chips">
          <legend>過去に参加したチームから選ぶ</legend>
          {past.map((n) => (
            <label key={n} className="chip">
              <input type="checkbox" checked={teams.includes(n)} onChange={() => toggle(n)} />
              <span><Icon name={teams.includes(n) ? 'check' : 'plus'} /><Name text={n} /></span>
            </label>
          ))}
        </fieldset>
      )}
      <form
        className="inline-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (onSubmit) { onSubmit(); return; }
          const n = clean(typed);
          if (!n) return;
          if (teams.includes(n) || exclude.includes(n)) { onError(`「${n}」はすでに入っています。別の名前を入力してください。`); return; }
          onChange({ teams: [...teams, n], typed: '' });
        }}
      >
        <Field label="新しいチーム名" error={error} hint="合併は「営企・情シス」、分割は「営企A」「営企B」のように入力します。">
          {(p) => <input {...p} type="text" required={!onSubmit} maxLength={30} autoComplete="off" value={typed} onChange={(e) => { onChange({ teams, typed: e.target.value }); onError(''); }} />}
        </Field>
        {!onSubmit && <button type="submit" className="btn"><Icon name="plus" />加える</button>}
      </form>
      {added.length > 0 && (
        <ul className="chip-list" aria-label="新しく加えるチーム">
          {added.map((n) => (
            <li key={n}><Name text={n} /><button type="button" className="btn-icon" aria-label={`${n}を外す`} onClick={() => toggle(n)}><Icon name="close" /></button></li>
          ))}
        </ul>
      )}
    </div>
  );
}

const DRAFT = 'futsal-league:new-tournament';
/** courts は、変えるまでは null（前の大会と同じコート） */
interface Draft extends Picked { name: string; heldOn: string; courts: string[] | null }
const EMPTY: Draft = { name: '', heldOn: '', courts: null, teams: [], typed: '' };

export function AdminNew() {
  useTitle('新しい大会を作る');
  const navigate = useNavigate();
  // 途中で別の画面に移ったりログインが切れたりしても、タブを閉じるまでは入力を残す
  const [draft, setDraft] = useState<Draft>(() => {
    try { return { ...EMPTY, ...JSON.parse(sessionStorage.getItem(DRAFT) ?? '{}') as Partial<Draft> }; } catch { return EMPTY; }
  });
  const update = (next: Partial<Draft>) => {
    const merged = { ...draft, ...next };
    setDraft(merged);
    try { sessionStorage.setItem(DRAFT, JSON.stringify(merged)); } catch { /* 残せなくても作成はできる */ }
  };
  const [error, setError] = useState('');
  const { name, heldOn } = draft;
  const teams = pickedTeams(draft);
  const { run, pending } = useAction();
  const { data: lastCourts } = useLoad<string[]>('/admin/default-courts');
  const courts = (draft.courts ?? lastCourts)?.map((n) => ({ name: n, from: null }));
  const courtSection = useRef<HTMLElement>(null);

  const create = () => run(async () => {
    const { id } = await api<{ id: string }>('POST', '/admin/tournaments', { name, heldOn, teams, courts: courts?.map((c) => c.name) });
    try { sessionStorage.removeItem(DRAFT); } catch { /* 何もしない */ }
    void navigate(`/t/${id}`, { replace: true });
  }, '大会を作成しました');

  return (
    <div className="page stack">
      <h1>新しい大会を作る</h1>
      <form id="create" className="stack" onSubmit={(e) => {
        e.preventDefault();
        const duplicate = duplicateCourt(courts ?? []);
        if (duplicate >= 0) { courtSection.current?.querySelectorAll('input')[duplicate]?.focus(); return; }
        void create();
      }}>
        <div className="form-grid card">
        <Field label="大会名">
          {(p) => <input {...p} type="text" required maxLength={50} autoComplete="off" placeholder="例：20XX年度第N回本社部フットサルリーグ" value={name} onChange={(e) => update({ name: e.target.value })} />}
        </Field>
        <DateField label="開催日（任意）" hint="空欄でも作成できます。あとから「管理」で設定できます。" value={heldOn} onChange={(v) => update({ heldOn: v })} />
        </div>
        {courts && (
          <section ref={courtSection} className="stack-tight card" aria-labelledby="courts">
            <div className="section-head">
              <h2 id="courts">コート</h2>
              <p className="muted"><span className="num">{courts.length}</span>面</p>
            </div>
            <CourtFields courts={courts} onChange={(next) => update({ courts: next.map((c) => c.name) })} />
          </section>
        )}
      </form>
      <section className="stack card" aria-labelledby="teams">
        <div className="section-head">
          <h2 id="teams">参加チーム</h2>
          <p className="muted"><span className="num">{teams.length}</span>チーム</p>
        </div>
        <TeamPicker value={draft} onChange={update} error={error} onError={setError} />
      </section>
      <div className="submit-bar">
        <button type="submit" form="create" className="btn btn-primary btn-wide" disabled={pending}>
          {teams.length ? `${teams.length}チームで大会を作成する` : '大会を作成する'}
        </button>
        <p className="muted small">チームとコートは、作成後や大会当日にも変えられます。</p>
      </div>
    </div>
  );
}
