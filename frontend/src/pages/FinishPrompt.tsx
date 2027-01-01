import { useNavigate } from 'react-router';
import type { TournamentStatus } from '../../../shared/types';
import { api } from '../api';
import { Notice, useAction, useFeedback } from '../ui';
import { useTournamentContext } from './context';

export const STEPS: { status: TournamentStatus; label: string; note: string }[] = [
  { status: 'preparing', label: '準備中', note: '参加者はメンバー登録だけできます。' },
  { status: 'active', label: '開催中', note: '参加者は得点入力とメンバー登録ができます。' },
  { status: 'finished', label: '終了', note: '参加者は見るだけになります。記録の訂正は管理者だけができます。' },
];

/** 大会の状態を、確認してから変える。変えたら true を返す */
export function useChangeStatus() {
  const { detail: { tournament, matches }, refresh } = useTournamentContext();
  const { run, pending } = useAction();
  const { confirm } = useFeedback();
  const unfinished = matches.filter((m) => !m.finished).length;
  const change = async (status: TournamentStatus) => {
    const step = STEPS.find((s) => s.status === status)!;
    const ok = await confirm({
      title: `「${step.label}」に変更しますか`,
      body: (
        <>
          <p>{step.note}</p>
          {status === 'finished' && unfinished > 0 && (
            <Notice kind="warn"><p>結果が確定していない試合が{unfinished}試合あります。これらは順位に含まれません。</p></Notice>
          )}
        </>
      ),
      action: status === 'finished' ? '大会を終了する' : '変更する',
    });
    return ok && run(async () => { await api('PATCH', `/admin/tournaments/${tournament.id}`, { status }, { retry: true }); await refresh(); },
        `「${step.label}」に変更しました`);
  };
  return { change, pending };
}

/** すべての試合が確定したら、大会を終了にして優勝を発表するよう管理者に知らせる */
export function FinishPrompt() {
  const { detail: { tournament, matches }, isAdmin } = useTournamentContext();
  const { change, pending } = useChangeStatus();
  const navigate = useNavigate();
  if (!isAdmin || tournament.status !== 'active' || matches.length === 0 || matches.some((m) => !m.finished)) return null;
  return (
    <section className="confirm-prompt" aria-labelledby="finish-prompt">
      <h2 id="finish-prompt">すべての試合が終わりました</h2>
      <p>大会を終了にすると、順位の画面で優勝チームを発表します。</p>
      <button type="button" className="btn btn-primary" disabled={pending}
        onClick={async () => { if (await change('finished')) void navigate(`/t/${tournament.id}/ranking`); }}>大会を終了して優勝を発表する</button>
    </section>
  );
}
