import { useRef } from 'react';
import { CourtLines } from '../ui';
import { use3d } from '../use3d';

/** 大会名の下に描くコート。stadium を付けると夜のスタジアムを3Dで重ねる */
export function Floor({ stadium = false }: { stadium?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const { ready } = use3d(stadium, async (events) => {
    const { startStadium } = await import('../three/stadium');
    return startStadium(ref.current!.parentElement!, ref.current!, events);
  });
  return <div ref={ref} className={`floor${stadium ? ' floor-stadium' : ''}${ready ? ' is-3d' : ''}`}><CourtLines /></div>;
}
