/** 年度（4月始まり） */
export function fiscalYear(heldOn: string): number {
  const [year, month] = heldOn.split('-').map(Number) as [number, number];
  return month >= 4 ? year : year - 1;
}

/** 570 → "9:30" */
export function formatTime(min: number): string {
  return `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}`;
}

/** 570 → "09:30"（input[type=time] 用） */
export function toTimeValue(min: number): string {
  return formatTime(min).padStart(5, '0');
}

/** "09:30" → 570。不正な値は null */
export function parseTime(value: string): number | null {
  const m = /^(\d{1,2}):(\d{2})/.exec(value);
  if (!m) return null;
  const min = Number(m[1]) * 60 + Number(m[2]);
  return min < 24 * 60 && Number(m[2]) < 60 ? min : null;
}

/** 開催日の指定時刻（0時からの分）を過ぎたか。端末の時計で判断する */
export function isPast(heldOn: string, min: number, now: Date): boolean {
  const [y, m, d] = heldOn.split('-').map(Number) as [number, number, number];
  return now.getTime() >= new Date(y, m - 1, d, 0, min).getTime();
}

/** 実在する日付かどうか */
export function isValidDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}
