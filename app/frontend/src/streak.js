export const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Days in a row with an attempt, ending today, or yesterday if today has none yet. */
export function streak(days, now = new Date()) {
  const seen = new Set(days);
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
  if (!seen.has(dayKey(day))) day.setDate(day.getDate() - 1);
  let count = 0;
  while (seen.has(dayKey(day))) { count += 1; day.setDate(day.getDate() - 1); }
  return count;
}
