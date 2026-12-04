import { LEVELS } from '../src/campaign';
import { GRID, PipeNet, World, verifyLevel } from '../src/logic';

let ok = true;
for (const lvl of LEVELS) {
  const w = new World(lvl);
  const sizeOk = lvl.size.every((s) => Math.abs(s / GRID - Math.round(s / GRID)) < 1e-9);
  if (lvl.sandbox) {
    console.log(`· Level ${lvl.id} ${lvl.name}: sandbox (skipped)`);
    continue;
  }
  const t0 = performance.now();
  const sol = [2, 1, 0].map((k) => verifyLevel(w, k)).find(Boolean) ?? null;
  const ms = (performance.now() - t0).toFixed(0);
  if (!sol || !sizeOk) {
    ok = false;
    console.log(`✗ Level ${lvl.id} ${lvl.name}: ${sizeOk ? 'UNSOLVABLE' : 'size not on grid'}`);
    continue;
  }
  const st = sol.stats;
  console.log(
    `✓ Level ${lvl.id} ${lvl.name}: ${sol.length.toFixed(2)} m / ${lvl.budget.length} m${lvl.conceal ? ` (lộ ${sol.exposed.toFixed(2)} m)` : ""}, ` +
      `${sol.elbows} elbows / ${lvl.budget.elbows}, taps ${st.tapPressure.map((p) => p?.toFixed(2)).join(', ')} bar (min ${lvl.pressure.min}) [${ms} ms]`,
  );
  sol.net.branches.forEach((b, i) => console.log(`   b${i}${b.parent >= 0 ? `<-b${b.parent}` : ''}:`, b.pts.map((c) => `(${c.join(',')})`).join(' → ')));
  void PipeNet;
}
process.exit(ok ? 0 : 1);
