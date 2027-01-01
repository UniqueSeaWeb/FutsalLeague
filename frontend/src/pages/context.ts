import { useOutletContext } from 'react-router';
import type { TournamentDetail } from '../../../shared/types';

export interface TournamentContext {
  detail: TournamentDetail;
  refresh: () => Promise<void>;
  isAdmin: boolean;
  canEditMembers: boolean;
  canEditScores: boolean;
  nameOf: (entryId: string) => string;
}
export const useTournamentContext = () => useOutletContext<TournamentContext>();
