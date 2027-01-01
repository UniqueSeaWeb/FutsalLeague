import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { api } from '../api';
import { useLoad, useTitle } from '../hooks';
import { Field, Icon, Name, useAction, useFeedback } from '../ui';

/** 過去のチームから選ぶ、または新しい名前を入力して、追加するチームを決める */
export function TeamPicker({ value, onChange, exclude = [] }: {
  value: string[]; onChange: (names: string[]) => void; exclude?: string[];
}) {
  const { data } = useLoad<{ name: string }[]>('/admin/past-teams');
  const { toast } = useFeedback();
  const [name, setName] = useState('');
  const past = (data ?? []).map((t) => t.name).filter((n) => !exclude.includes(n));
  const added = value.filter((n) => !past.includes(n));
  const toggle = (n: string) => onChange(value.includes(n) ? value.filter((v) => v !== n) : [...value, n]);

  return (
    <div className="stack">
      {past.length > 0 && (
        <fieldset className="chips">
          <legend>過去に参加したチームから選ぶ</legend>
          {past.map((n) => (
            <label key={n} className="chip">
              <input type="checkbox" checked={value.includes(n)} onChange={() => toggle(n)} />
              <span><Icon name={value.includes(n) ? 'check' : 'plus'} /><Name text={n} /></span>
            </label>
          ))}
        </fieldset>
      )}
      <form
        className="inline-form"
        onSubmit={(e) => {
          e.preventDefault();
          const n = name.replace(/\s+/g, ' ').trim();
          if (!n) return;
          if (value.includes(n) || exclude.includes(n)) { toast(`「${n}」はすでに入っています`, 'error'); return; }
          onChange([...value, n]);
          setName('');
        }}
      >
        <Field label="新しいチーム名" hint="合併は「営企・情シス」、分割は「営企A」「営企B」のように入力します。">
          {(p) => <input {...p} type="text" required maxLength={30} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />}
        </Field>
        <button type="submit" className="btn"><Icon name="plus" />加える</button>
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

const today = () => {
  const d = new Date();
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
};

export function AdminNew() {
  useTitle('新しい大会を作る');
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [heldOn, setHeldOn] = useState(today);
  const [teams, setTeams] = useState<string[]>([]);
  const { run, pending } = useAction();

  const create = () => run(async () => {
    const { id } = await api<{ id: string }>('POST', '/admin/tournaments', { name, heldOn, teams });
    void navigate(`/t/${id}`, { replace: true });
  }, '大会を作成しました');

  return (
    <div className="page stack">
      <p><Link className="back" to="/"><Icon name="back" />大会一覧へ戻る</Link></p>
      <h1>新しい大会を作る</h1>
      <form id="create" className="form-grid card" onSubmit={(e) => { e.preventDefault(); void create(); }}>
        <Field label="大会名">
          {(p) => <input {...p} type="text" required maxLength={50} autoComplete="off" placeholder="例：第1回 本社部フットサルリーグ" value={name} onChange={(e) => setName(e.target.value)} />}
        </Field>
        <Field label="開催日">
          {(p) => <input {...p} type="date" required value={heldOn} onChange={(e) => setHeldOn(e.target.value)} />}
        </Field>
      </form>
      <section className="stack card" aria-labelledby="teams">
        <div className="section-head">
          <h2 id="teams">参加チーム</h2>
          <p className="muted"><span className="num">{teams.length}</span>チーム</p>
        </div>
        <TeamPicker value={teams} onChange={setTeams} />
      </section>
      <div className="submit-bar">
        <button type="submit" form="create" className="btn btn-primary btn-wide" disabled={pending}>
          {teams.length ? `${teams.length}チームで大会を作成する` : '大会を作成する'}
        </button>
        <p className="muted small">チームは作成後や大会当日にも追加できます。</p>
      </div>
    </div>
  );
}
