export function summarize(rows: { ms?: number; failure?: string }[]) {
  const times = rows
    .flatMap(({ ms }) =>
      typeof ms === "number" && Number.isFinite(ms) && ms >= 0 ? [ms] : [],
    )
    .sort((a, b) => a - b);
  const n = times.length;
  return {
    success: n,
    total: rows.length,
    median: n
      ? (times[Math.floor((n - 1) / 2)] + times[Math.floor(n / 2)]) / 2
      : null,
    p95: n ? times[Math.ceil(0.95 * n) - 1] : null,
  };
}
