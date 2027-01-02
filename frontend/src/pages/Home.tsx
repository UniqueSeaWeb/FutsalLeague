import { useState } from 'react';
import { Link } from 'react-router';
import { fiscalYear } from '../../../shared/date';
import type { TournamentSummary } from '../../../shared/types';
import { useIsAdmin } from '../api';
import { useLoad, useTitle } from '../hooks';
import { Field, formatDate, Icon, LoadError, Loading, Phrased, StatusTag, TeamName } from '../ui';
import { Floor } from './Floor';

export function Home() {
  useTitle();
  const { data, error, reload } = useLoad<TournamentSummary[]>('/tournaments');
  const [year, setYear] = useState('');
  const isAdmin = useIsAdmin();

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
    .sort((a, b) => order[a.status] - order[b.status]
      // 開催中は新しい順、準備中は近い順。未定は最後
      || (a.status === 'active' ? b.heldOn.localeCompare(a.heldOn) : (a.heldOn || '9').localeCompare(b.heldOn || '9')));
  const past = data.filter((t) => t.status === 'finished');
  const years = [...new Set(past.map((t) => fiscalYear(t.heldOn)))].sort((a, b) => (b ?? 0) - (a ?? 0)); // 未定は最後
  const shown = years.filter((y) => !year || String(y) === year);

  return (
    <>
      <h1 className="sr-only">大会一覧</h1>
      <div className="heroes">
        {current.map((t, i) => (
          <section key={t.id} className="hero" aria-labelledby={`t-${t.id}`}>
            <div className="hero-inner">
              <p className="hero-meta"><StatusTag status={t.status} />{formatDate(t.heldOn)}<span>{t.entryCount}チーム</span></p>
              <h2 id={`t-${t.id}`}><Phrased text={t.name} /></h2>
              <div className="hero-links">
                <Link className="btn btn-primary btn-next" to={`/t/${t.id}`}>対戦表を見る<Icon name="arrow" /></Link>
                {t.status === 'active'
                  ? <Link className="btn btn-text" to={`/t/${t.id}/ranking`}>順位を見る<Icon name="arrow" /></Link>
                  : <Link className="btn btn-text" to={`/t/${t.id}/teams`}>メンバーを登録する<Icon name="arrow" /></Link>}
              </div>
            </div>
            <Floor stadium={i === 0} />
          </section>
        ))}
        {current.length === 0 && (
          <section className="hero">
            <div className="hero-inner">
              <h2>予定されている大会はありません</h2>
              <p>次の大会が決まると、ここに表示されます。</p>
            </div>
            <Floor stadium />
          </section>
        )}
      </div>

      {isAdmin && (
        <div className="page page-create">
          <p>チームを選んで、対戦表を自動で組みます。</p>
          <Link className="btn btn-primary" to="/new"><Icon name="plus" />新しい大会を作る</Link>
        </div>
      )}

      <section className="page stack" aria-labelledby="history">
        <div className="section-head">
          <h2 id="history">過去の大会</h2>
          {years.length > 1 && (
            <Field label="年度">
              {(p) => (
                <select
                  {...p} className="pulldown" value={year} onChange={(e) => setYear(e.target.value)}
                  // 指やマウスで選んだあとは、フォーカスの枠を出さない（キーボードで操作したときだけ出す）
                  onPointerDown={(e) => { e.currentTarget.dataset.pointer = ''; }}
                  onKeyDown={(e) => { delete e.currentTarget.dataset.pointer; }}
                  onBlur={(e) => { delete e.currentTarget.dataset.pointer; }}
                >
                  <option value="">すべて</option>
                  {years.map((y) => <option key={y} value={String(y)}>{y ? `${y}年度` : '開催日未定'}</option>)}
                </select>
              )}
            </Field>
          )}
        </div>
        {past.length === 0 && <div className="card empty"><Icon name="trophy" /><p>終了した大会はまだありません。</p></div>}
        {shown.map((y) => (
          <section key={y} className="year" aria-labelledby={`y-${y}`}>
            <h3 id={`y-${y}`}>{y ? <><span className="num">{y}</span>年度</> : '開催日未定'}</h3>
            <ul className="rows card">
              {past.filter((t) => fiscalYear(t.heldOn) === y).map((t) => (
                <li key={t.id}>
                  <Link className="row-link" to={`/t/${t.id}/ranking`}>
                    <span className="row-main">
                      <strong><Phrased text={t.name} /></strong>
                      <span className="muted">{formatDate(t.heldOn)}</span>
                      {t.champion && <span className="champion"><Icon name="trophy" />優勝 <TeamName text={t.champion} /></span>}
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
