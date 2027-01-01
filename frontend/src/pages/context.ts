import type { ReactNode } from 'react';
import { useOutletContext } from 'react-router';
import type { TournamentDetail } from '../../../shared/types';

export interface TournamentContext {
  detail: TournamentDetail;
  refresh: () => Promise<void>;
  isAdmin: boolean;
  canEditMembers: boolean;
  canEditScores: boolean;
  nameOf: (entryId: string) => string;
  bibOf: (entryId: string) => ReactNode;
}
export const useTournamentContext = () => useOutletContext<TournamentContext>();
