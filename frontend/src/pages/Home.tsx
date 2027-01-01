import { useState } from 'react';
import { Link } from 'react-router';
import { fiscalYear } from '../../../shared/date';
import type { TournamentSummary } from '../../../shared/types';
import { useLoad, useTitle } from '../hooks';
import { CourtLines, Field, formatDate, Icon, LoadError, Loading, StatusTag } from '../ui';

export function Home() {
  useTitle();
  const { data, error, reload } = useLoad<TournamentSummary[]>('/tournaments');
  const [year, setYear] = useState('');

  if (!data) {
    return (
      <div className="page stack">
        <h1>大会一覧</h1>
        {error ? <LoadError message={error} onRetry={reload} /> : <Loading />}
      </div>
    );
  }

  const order = { active: 0, preparing: 1, finished: 2 };
  const current = data
    .filter((t) => t.status !== 'finished')
    .sort((a, b) => order[a.status] - order[b.status] || a.heldOn.localeCompare(b.heldOn));
  const past = data.filter((t) => t.status === 'finished');
  const years = [...new Set(past.map((t) => fiscalYear(t.heldOn)))].sort((a, b) => b - a);
  const shown = years.filter((y) => !year || String(y) === year);

  return (
    <>
      <h1 className="sr-only">大会一覧</h1>
      {current.map((t) => (
        <section key={t.id} className="court hero" aria-labelledby={`t-${t.id}`}>
          <CourtLines />
          <div className="hero-inner">
            <p className="hero-meta"><StatusTag status={t.status} />{formatDate(t.heldOn)}</p>
            <h2 id={`t-${t.id}`}>{t.name}</h2>
            <p>{t.entryCount}チームが参加</p>
            <div className="hero-links">
              <Link className="btn btn-primary" to={`/t/${t.id}`}>対戦表を見る</Link>
              {t.status === 'active'
                ? <Link className="btn" to={`/t/${t.id}/ranking`}>順位を見る</Link>
                : <Link className="btn" to={`/t/${t.id}/teams`}>メンバーを登録する</Link>}
            </div>
          </div>
        </section>
      ))}
      {current.length === 0 && (
        <section className="court hero">
          <CourtLines />
          <div className="hero-inner">
            <h2>予定されている大会はありません</h2>
            <p>次の大会が決まると、ここに表示されます。</p>
          </div>
        </section>
      )}

      <section className="page stack" aria-labelledby="history">
        <div className="section-head">
          <h2 id="history">過去の大会</h2>
          {years.length > 1 && (
            <Field label="年度">
              {(p) => (
                <select {...p} value={year} onChange={(e) => setYear(e.target.value)}>
                  <option value="">すべて</option>
                  {years.map((y) => <option key={y} value={y}>{y}年度</option>)}
                </select>
              )}
            </Field>
          )}
        </div>
        {past.length === 0 && <p className="muted">終了した大会はまだありません。</p>}
        {shown.map((y) => (
          <section key={y} className="year" aria-labelledby={`y-${y}`}>
            <h3 id={`y-${y}`}><span className="num">{y}</span>年度</h3>
            <ul className="rows">
              {past.filter((t) => fiscalYear(t.heldOn) === y).map((t) => (
                <li key={t.id}>
                  <Link className="row-link" to={`/t/${t.id}/ranking`}>
                    <span className="row-main">
                      <strong>{t.name}</strong>
                      <span className="muted">{formatDate(t.heldOn)}</span>
                      {t.champion && <span className="champion"><Icon name="trophy" />優勝 {t.champion}</span>}
                    </span>
                    <Icon name="next" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </section>
    </>
  );
}
