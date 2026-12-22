/**
 * Watches frame pacing and steps quality down, at most twice and never back up.
 * @param {(level: number) => void} onSlow Called with 1, then with 2.
 * @returns {(gap: number) => void} Takes the time since the last frame in ms.
 */
export function createGovernor(onSlow) {
  const samples = [];
  let level = 0;
  return (gap) => {
    if (level > 1 || gap > 100) return;
    samples.push(gap);
    if (samples.length < 60) return;
    const median = samples.sort((a, b) => a - b)[30];
    samples.length = 0;
    /* A steady 30 Hz is the system saving power, not a slow device. */
    if (median > 22 && Math.abs(median - 33.3) > 2) {
      level += 1;
      onSlow(level);
    }
  };
}
