// NPS density fix test for Pick Pack Notes (Deno).
// Place at the repository root and run: deno test nps-fix_test.js
import { DIFFICULTIES, thinNotes } from "../src/rhythm-game.js";

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

// Representative NPS: same definition as patched measureNps
// (4s sliding windows from the first note, 70th percentile).
function measureNps(times) {
  if (times.length === 0) return 0;
  const duration = times[times.length - 1] - times[0];
  if (duration <= 4) return times.length / duration;
  const counts = [];
  let left = 0, right = 0;
  const t0 = times[0];
  for (let t = t0; t + 4 <= t0 + duration; t += 1) {
    while (left < times.length && times[left] < t) left++;
    if (right < left) right = left;
    while (right < times.length && times[right] < t + 4) right++;
    counts.push(right - left);
  }
  counts.sort((a, b) => a - b);
  return counts[Math.min(counts.length - 1, Math.floor(counts.length * 0.7))] /
    4;
}

function maxInWindow(times, win) {
  let best = 0, left = 0;
  for (let right = 0; right < times.length; right++) {
    while (times[right] - times[left] >= win) left++;
    best = Math.max(best, right - left + 1);
  }
  return best;
}

function gridNotes(
  { bpm, div, dur, seconds, offset = 0, pitches = [60, 64], gap = null },
) {
  const notes = [];
  const step = 60 / bpm / div;
  for (let t = offset; t < offset + seconds; t += step) {
    if (gap && t >= gap[0] && t < gap[1]) continue;
    pitches.forEach((p, k) => {
      notes.push({
        noteNumber: p,
        startTime: t,
        endTime: t + dur,
        channel: k,
        velocity: 100,
        programNumber: 0,
      });
    });
  }
  notes.sort((a, b) => a.startTime - b.startTime);
  return notes;
}

function chart(notes, diffName) {
  const result = thinNotes(notes, 6, DIFFICULTIES[diffName]);
  const times = result.map((r) => r.startTime);
  return { result, times, rep: measureNps(times) };
}

function assertInBand(name, notes, diffName) {
  const [lo, hi] = DIFFICULTIES[diffName].targetNps;
  const { result, rep } = chart(notes, diffName);
  assert(
    rep >= lo && rep <= hi,
    `${name} ${diffName}: rep=${
      rep.toFixed(2)
    } not in [${lo}, ${hi}] (chart=${result.length})`,
  );
  return { result, rep };
}

// Reachability invariant from the generation passes: consecutive notes
// (slices included) never demand more lane shift than the plan interval
// allows (with the at-least-1 floor).
function assertReachable(name, result, diffName) {
  const planInterval = DIFFICULTIES[diffName].moveInterval * 1.2;
  for (let i = 1; i < result.length; i++) {
    const dt = Math.max(0, result[i].startTime - result[i - 1].startTime);
    const maxReach = Math.max(1, Math.floor(dt / planInterval));
    const shift = Math.abs(result[i].lane - result[i - 1].lane);
    assert(
      shift <= maxReach,
      `${name} ${diffName}: note ${i} shift=${shift} > maxReach=${maxReach} (dt=${
        dt.toFixed(3)
      })`,
    );
    assert(
      result[i].lane >= 0 && result[i].lane < 6 && result[i].width === 1,
      `${name} ${diffName}: note ${i} lane=${result[i].lane} width=${
        result[i].width
      }`,
    );
  }
}

// Positive control: BPM160 eighth-note grid (skyline melody stream is
// 5.33 notes/sec). Old code: NORMAL rep=5.50 (band 3.2-4.8) because the
// thinning interval (0.75/4.8=0.156s) is shorter than the grid spacing.
// Fixed code: rep=4.00.
Deno.test("grid160-8th: EASY/BASIC/NORMAL stay in band", () => {
  const grid160 = gridNotes({
    bpm: 160,
    div: 2,
    dur: 0.17,
    seconds: 100,
    offset: 1.5,
  });
  assertInBand("grid160-8th", grid160, "EASY");
  assertInBand("grid160-8th", grid160, "BASIC");
  const normal160 = assertInBand("grid160-8th", grid160, "NORMAL");
  assert(
    normal160.result.length >= 350 && normal160.result.length <= 420,
    `grid160-8th NORMAL chart=${normal160.result.length} not in [350, 420]`,
  );
  assertReachable("grid160-8th", normal160.result, "NORMAL");
});

// BLADES tempo (170 BPM eighth grid): old code NORMAL rep=5.75.
Deno.test("grid170-8th: NORMAL stays in band", () => {
  const grid170 = gridNotes({
    bpm: 170,
    div: 2,
    dur: 0.17,
    seconds: 100,
    offset: 1.411764,
  });
  assertInBand("grid170-8th", grid170, "NORMAL");
});

// 16th-note grid: old code EXPERT rep=10.75 (band 7-10).
Deno.test("grid160-16th: HARD/EXPERT stay in band", () => {
  const grid16 = gridNotes({
    bpm: 160,
    div: 4,
    dur: 0.09,
    seconds: 100,
    offset: 1.5,
  });
  assertInBand("grid160-16th", grid16, "HARD");
  const expert16 = assertInBand("grid160-16th", grid16, "EXPERT");
  assertReachable("grid160-16th", expert16.result, "EXPERT");
});

// Long notes are sliced into many collectible notes after thinning.
// Old code never counted slices: EASY rep=4.00 (band 1.5-2.5).
// The search now measures the final chart including slices.
Deno.test("long-notes: EASY/NORMAL stay in band despite slicing", () => {
  const longNotes = gridNotes({
    bpm: 60,
    div: 1,
    dur: 1.8,
    seconds: 100,
    offset: 1.0,
    pitches: [60],
  });
  assertInBand("long-notes", longNotes, "EASY");
  const longNormal = assertInBand("long-notes", longNotes, "NORMAL");
  assertReachable("long-notes", longNormal.result, "NORMAL");
});

// Sparse control: 1 note/sec melody stays below band by design
// (no filling beyond gap accompaniment), but must not exceed it.
Deno.test("sparse: NORMAL keeps notes, never exceeds band", () => {
  const sparse = gridNotes({
    bpm: 60,
    div: 1,
    dur: 0.4,
    seconds: 60,
    pitches: [60],
  });
  const sparseChart = chart(sparse, "NORMAL");
  assert(
    sparseChart.result.length >= 100 && sparseChart.rep <= 3.2,
    `sparse NORMAL chart=${sparseChart.result.length} rep=${
      sparseChart.rep.toFixed(2)
    }`,
  );
});

// Gap control: 10s of silence must not produce a catch-up burst.
Deno.test("gap: NORMAL in band, no burst after silence", () => {
  const gapNotes = gridNotes({
    bpm: 160,
    div: 2,
    dur: 0.17,
    seconds: 100,
    offset: 1.5,
    gap: [41.5, 51.5],
  });
  const gapChart = chart(gapNotes, "NORMAL");
  const afterGap = gapChart.times.filter((t) => t >= 51.5 && t < 52.5).length;
  assert(
    gapChart.rep >= 3.2 && gapChart.rep <= 4.8,
    `gap NORMAL rep=${
      gapChart.rep.toFixed(2)
    } not in [3.2, 4.8] (chart=${gapChart.result.length})`,
  );
  assert(
    afterGap <= 6 && maxInWindow(gapChart.times, 1) <= 7,
    `gap NORMAL burst: afterGap1s=${afterGap} max1s=${
      maxInWindow(gapChart.times, 1)
    }`,
  );
});
