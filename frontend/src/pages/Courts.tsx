import { useEffect, useRef } from 'react';
import type { CourtInput } from '../../../shared/types';
import { Field, Icon } from '../ui';

const MAX = 10;
const EXAMPLES = ['例：クラブハウス側', '例：真ん中', '例：クラブハウス逆側'];

/** ほかと同じ名前のコートの位置。なければ -1 */
export const duplicateCourt = (courts: CourtInput[]) => {
  const names = courts.map((c) => c.name.trim());
  return names.findIndex((n, i) => n && names.indexOf(n) !== i);
};

/** コートの一覧の入力。欄の数がそのままコート数になる。onRemove が false を返したら削除しない */
export function CourtFields({ courts, onChange, onRemove }: {
  courts: CourtInput[]; onChange: (next: CourtInput[]) => void; onRemove?: (court: CourtInput) => boolean;
}) {
  const list = useRef<HTMLUListElement>(null);
  const add = useRef<HTMLButtonElement>(null);
  const added = useRef(false);
  useEffect(() => {
    if (added.current) [...list.current!.querySelectorAll('input')].at(-1)?.focus();
    added.current = false;
  }, [courts.length]);
  const duplicate = duplicateCourt(courts);

  return (
    <>
      <ul ref={list} className="court-list">
        {courts.map((court, i) => (
          <li key={i}>
            <Field label={`コート${i + 1}`} {...(duplicate === i && { error: 'ほかのコートと同じ名前です。' })}>
              {(p) => <input {...p} type="text" required maxLength={12} autoComplete="off" placeholder={EXAMPLES[i]} value={court.name} onChange={(e) => onChange(courts.map((c, j) => (j === i ? { ...c, name: e.target.value } : c)))} />}
            </Field>
            {courts.length > 1 && (
              <button type="button" className="btn-icon" aria-label={`コート${i + 1}${court.name && `（${court.name}）`}を削除`}
                onClick={() => {
                  if (onRemove?.(court) === false) return;
                  onChange(courts.filter((_, j) => j !== i));
                  add.current?.focus({ preventScroll: true });
                }}><Icon name="trash" /></button>
            )}
          </li>
        ))}
      </ul>
      <p><button ref={add} type="button" className="btn" disabled={courts.length >= MAX} onClick={() => { added.current = true; onChange([...courts, { name: '', from: null }]); }}><Icon name="plus" />コートを追加する</button></p>
    </>
  );
}
