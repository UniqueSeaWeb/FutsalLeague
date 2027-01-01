import { useEffect, useRef, useState } from 'react';
import type { StageEvents } from './three/stage';

interface Stage { dispose: () => void }

/**
 * 飾りの3Dを、文字やボタンが出たあとに読み込んで始める。
 * 使えない端末や通信量を節約する設定では ready が false のままになり、代わりの絵が残る
 */
export function use3d<T extends Stage>(enabled: boolean, load: (events: StageEvents) => Promise<T>) {
  const [ready, setReady] = useState(false);
  const stage = useRef<T | null>(null);
  const loader = useRef(load);

  useEffect(() => {
    const connection = (navigator as { connection?: { saveData?: boolean } }).connection;
    if (!enabled || connection?.saveData) return;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let gone = false;
    const timer = setTimeout(async () => {
      try {
        const started = await loader.current({ still, onReady: () => setReady(!gone), onLost: () => setReady(false) });
        if (gone) started.dispose(); else stage.current = started;
      } catch { /* 3Dが使えなくても、代わりの絵が残る */ }
    }, 200);
    return () => {
      gone = true;
      clearTimeout(timer);
      stage.current?.dispose();
      stage.current = null;
      setReady(false);
    };
  }, [enabled]);

  return { ready, stage };
}
