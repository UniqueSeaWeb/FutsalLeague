import { Name } from '../ui';
import { useTournamentContext } from './context';

export function CourtName({ court }: { court: number }) {
  return <Name text={useTournamentContext().detail.tournament.courtNames[court - 1] ?? `コート${court}`} />;
}
