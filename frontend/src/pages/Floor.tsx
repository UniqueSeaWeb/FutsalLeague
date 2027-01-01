import { useEffect, useRef, useState } from 'react';
import { CourtLines } from '../ui';

/**
 * 大会名の下に描くコート。stadium を付けると夜のスタジアムを3Dで重ねる。
 * 3Dは文字とボタンが出たあとに読み込み、使えない端末ではコートの線画のままにする
 */
export function Floor({ stadium = false }: { stadium?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const floor = ref.current!;
    const connection = (navigator as { connection?: { saveData?: boolean } }).connection;
    if (!stadium || connection?.saveData) return;
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let dispose: (() => void) | undefined;
    let gone = false;
    const start = async () => {
      try {
        const { startStadium } = await import('../stadium');
        if (gone) return;
        dispose = startStadium(floor.parentElement!, floor, { still: reduced.matches, onReady: () => setReady(true), onLost: () => setReady(false) });
      } catch { /* 3Dが使えなくても、線画のコートが残る */ }
    };
    const timer = setTimeout(start, 200);
    return () => {
      gone = true;
      clearTimeout(timer);
      dispose?.();
      setReady(false);
    };
  }, [stadium]);

  return <div ref={ref} className={`floor${stadium ? ' floor-stadium' : ''}${ready ? ' is-3d' : ''}`}><CourtLines /></div>;
}
