// main.ts — the harness driver for this diff-speed entry.
//
// Reads every case from /input/cases.json, answers each with solve.js's
// run, and writes the answers, one per case in the cases' order, to
// /output/answers.json. MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR stand in
// for the mounts outside a container. The output directory is only ever
// created when missing and written into — never removed: in the grading
// sandbox it is a mount whose parent is read-only.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setFlagsFromString } from 'node:v8';

// The house baseline runs with V8's incremental marking off; do the same
// before solve.js is imported, so the collector's threads do not share
// the one CPU with the search.
setFlagsFromString('--no-incremental-marking');
const { run } = await import('./solve.js');

const inputDir = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const cases = JSON.parse(readFileSync(join(inputDir, 'cases.json'), 'utf8'));
const answers = new Array(cases.length);
for (let i = 0; i < cases.length; i++) {
  answers[i] = run(cases[i].input);
}

mkdirSync(outputDir, { recursive: true });
writeFileSync(join(outputDir, 'answers.json'), JSON.stringify(answers));
