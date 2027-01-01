import { useId, useRef, useState } from 'react';
import { Icon, Name } from '../ui';
import { use3d } from '../use3d';

/** 優勝チームの発表。シュートがゴールに入り、ネットが揺れる3Dを添える */
export function Winner({ name }: { name: string }) {
  const host = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const [goals, setGoals] = useState(0);
  const [moves, setMoves] = useState(false);
  const { ready, stage } = use3d(true, async (events) => {
    const { startWinner } = await import('../three/winner');
    const started = startWinner(host.current!, area.current!, { ...events, onGoal: () => setGoals((n) => n + 1) });
    setMoves(!events.still);
    return started;
  });
  return (
    <div ref={host} className={`winner${ready ? ' is-3d' : ''}`}>
      {/* ゴールの瞬間に key が変わり、文字が弾む */}
      <p key={goals} className={`winner-name${goals ? ' is-goal' : ''}`}>
        <Icon name="trophy" /><span>優勝<strong><Name text={name} lines={2} /></strong></span>
      </p>
      <div ref={area} className="winner-goal"><GoalLines /></div>
      <div className="winner-again">
        {ready && moves && <button type="button" className="btn btn-ghost" onClick={() => stage.current?.replay()}>もう一度見る</button>}
      </div>
    </div>
  );
}

/** 3Dが出るまでと、使えないときのゴールの線画 */
function GoalLines() {
  const id = useId();
  return (
    <svg className="goal-lines" viewBox="0 0 312 208" aria-hidden="true" focusable="false">
      <defs><pattern id={id} width="15" height="15" patternUnits="userSpaceOnUse" x="6" y="6"><path d="M0 0h15M0 0v15" /></pattern></defs>
      <rect x="6" y="6" width="300" height="202" fill={`url(#${id})`} stroke="none" />
      <path className="frame" d="M6 208V6h300v202" />
    </svg>
  );
}
