import { Name } from '../ui';
import { useTournamentContext } from './context';

/** コートの名前。決めていないコートは「コート1」のように番号で示す */
export const courtText = (names: string[], court: number) => names[court - 1] || `コート${court}`;

export function CourtName({ court }: { court: number }) {
  const name = useTournamentContext().detail.tournament.courtNames[court - 1];
  return name ? <Name text={name} /> : <>コート<span className="num">{court}</span></>;
}
