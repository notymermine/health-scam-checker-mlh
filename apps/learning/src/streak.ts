export type Clock = () => Date;

export function localDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function ordinal(key: string): number {
  const [year, month, day] = key.split("-").map(Number);
  return Math.floor(Date.UTC(year ?? 0, (month ?? 1) - 1, day ?? 1) / 86_400_000);
}

export function recordActivity(activityDates: readonly string[], clock: Clock = () => new Date()): string[] {
  return [...new Set([...activityDates, localDateKey(clock())])].sort();
}

export function deriveStreak(activityDates: readonly string[], clock: Clock = () => new Date()): { count: number; practicedToday: boolean } {
  const dates = [...new Set(activityDates)].sort();
  const today = localDateKey(clock());
  const practicedToday = dates.includes(today);
  if (!dates.length) return { count: 0, practicedToday };
  const last = dates.at(-1)!;
  const gap = ordinal(today) - ordinal(last);
  if (gap > 1 || gap < 0) return { count: 0, practicedToday };
  let count = 1;
  for (let index = dates.length - 1; index > 0; index -= 1) {
    if (ordinal(dates[index]!) - ordinal(dates[index - 1]!) !== 1) break;
    count += 1;
  }
  return { count, practicedToday };
}
