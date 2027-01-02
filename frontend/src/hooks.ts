import { useCallback, useEffect, useRef, useState } from 'react';
import type { Entry, TournamentDetail } from '../../shared/types';
import { api, ApiError, errorMessage } from './api';

const SITE = '本社部フットサルリーグ';
export function useTitle(title?: string) {
  useEffect(() => { document.title = title ? `${title}｜${SITE}` : SITE; }, [title]);
}

/** 現在時刻。時刻で変わる表示のため、1分ごとに更新する */
export function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** 1回だけ読み込むデータ */
export function useLoad<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    try {
      setData(await api<T>('GET', path));
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [path]);
  useEffect(() => { void reload(); }, [reload]);
  return { data, error, reload };
}

/** 大会データ。画面を表示している間だけ定期的に更新を確認する */
export function useTournament(id: string) {
  const [detail, setDetail] = useState<TournamentDetail | null>(null);
  const [error, setError] = useState<{ message: string; notFound: boolean } | null>(null);
  const revision = useRef(0);

  /** 取得できたかどうかを返す */
  const refresh = useCallback(async () => {
    try {
      const next = await api<TournamentDetail | null>('GET', `/tournaments/${id}?since=${revision.current}`);
      setError(null);
      // 応答の順序が入れ替わっても、古いデータで上書きしない
      if (next && next.tournament.revision > revision.current) {
        revision.current = next.tournament.revision;
        setDetail(next);
      }
      return true;
    } catch (e) {
      setError({ message: errorMessage(e), notFound: e instanceof ApiError && e.status === 404 });
      return false;
    }
  }, [id]);

  useEffect(() => { void refresh(); }, [refresh]);

  const status = detail?.tournament.status;
  useEffect(() => {
    const interval = setInterval(() => {
      if (!document.hidden) void refresh();
    }, status === 'active' ? 15_000 : 60_000);
    const onVisible = () => { if (!document.hidden) void refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refresh, status]);

  return { detail, error, refresh };
}

const MY_TEAM_NAME = 'futsal-league:my-team-name';
const MY_TEAM_LATER = 'futsal-league:my-team-later';

/**
 * マイチーム。大会ごとに端末へ保存する。
 * まだ選んでいない大会では、前に選んだチームと同じ名前のチームを使う
 */
export function useMyTeam(tournamentId: string, entries: Entry[]) {
  const key = `futsal-league:my-team:${tournamentId}`;
  const [saved, setSaved] = useState(() => {
    try { return { id: localStorage.getItem(key), name: localStorage.getItem(MY_TEAM_NAME) }; } catch { return { id: null, name: null }; }
  });
  const mine = entries.find((e) => (saved.id === null ? e.name === saved.name : e.id === saved.id))?.id ?? '';
  const setMine = (id: string) => {
    const name = entries.find((e) => e.id === id)?.name ?? null;
    setSaved({ id, name });
    try {
      localStorage.setItem(key, id);
      if (name) localStorage.setItem(MY_TEAM_NAME, name); else localStorage.removeItem(MY_TEAM_NAME);
    } catch { /* 保存できなくても表示には影響しない */ }
  };
  // 「今はしない」を選んだ端末では、どの大会でも登録を勧めない
  const [later, setLater] = useState(() => { try { return localStorage.getItem(MY_TEAM_LATER) !== null; } catch { return false; } });
  const askLater = () => {
    setLater(true);
    try { localStorage.setItem(MY_TEAM_LATER, '1'); } catch { /* 保存できなくても表示には影響しない */ }
  };
  return { mine, setMine, later, askLater };
}
