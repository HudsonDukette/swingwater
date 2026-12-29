/* Dev helper: run the solver over all levels and report push counts, pivots used and timing.
   Usage: node tools/tune.cjs [ids] [maxPushesCap] [beam] */
const path = require('path');
const root = path.join(__dirname, '..');
require(path.join(root, 'levels.js'));
require(path.join(root, 'game.js'));
const SW = globalThis.Swingwater;
const LEVELS = globalThis.SWINGWATER_LEVELS;

const only = process.argv[2] && process.argv[2] !== 'all' ? process.argv[2].split(',').map(Number) : null;
const cap = Number(process.argv[3] || 9);
const beam = Number(process.argv[4] || 340);
let ok = 0;
let total = 0;

for (const lv of LEVELS) {
  if (only && !only.includes(lv.id)) continue;
  total++;
  let found = null;
  const t0 = Date.now();
  for (let mp = 1; mp <= cap && !found; mp++) {
    const r = SW.solve(lv, { maxPushes: mp, beam, maxT: 14 });
    if (r.cleared) found = r;
  }
  const ms = Date.now() - t0;
  const two = lv.pivots.length > 1;
  let viaCatch = '';
  if (two) {
    // Smallest push count when the second pivot must be used.
    for (let mp = 1; mp <= cap; mp++) {
      const r = SW.solve(lv, { maxPushes: mp, beam, maxT: 14, minPivot: 1 });
      if (r.cleared) { viaCatch = 'viaCatch=' + r.pushes; break; }
    }
    if (!viaCatch) viaCatch = 'viaCatch=NONE<=' + cap;
  }
  if (found) ok++;
  console.log(
    String(lv.id).padStart(2), lv.name.padEnd(18),
    found ? 'CLEAR' : 'FAIL ',
    'minPushes', String(found ? found.pushes : '-').padStart(2),
    'par', String(lv.par).padStart(2),
    'pivotsUsed', found ? found.pivotsUsed : '-',
    viaCatch,
    found ? ('winT ' + found.trace[found.trace.length - 1].t.toFixed(2)) : '',
    (ms + 'ms').padStart(7)
  );
}
console.log('cleared', ok, 'of', total);
