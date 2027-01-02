import { useOutletContext } from 'react-router';
import type { TournamentDetail } from '../../../shared/types';

export interface TournamentContext {
  detail: TournamentDetail;
  refresh: () => Promise<boolean>;
  isAdmin: boolean;
  canEditMembers: boolean;
  canEditScores: boolean;
  nameOf: (entryId: string) => string;
  /** マイチームのID。未登録なら空文字 */
  mine: string;
  setMine: (entryId: string) => void;
  /** マイチームの登録を勧めない */
  later: boolean;
  askLater: () => void;
  /** 対戦表をマイチームの試合だけにする */
  onlyMine: boolean;
  setOnlyMine: (value: boolean) => void;
}
export const useTournamentContext = () => useOutletContext<TournamentContext>();
