// Entry driver for diff-speed-01-run-20261126 (Node 22, type stripping).
//
// The harness runs `node /bot/main.ts`. It reads every case from the input
// directory, answers each one alone with run() from the solve.js sitting
// next to this file, and writes the answers in order to answers.json in the
// output directory. Paths are resolved relative to this file, never to the
// working directory; the input/output directories come from the environment
// (MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR) and default to /input and
// /output. Nothing here deletes anything: the output directory is created
// when missing and only answers.json inside it is written.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setFlagsFromString } from 'node:v8';

// Keep V8's incremental marking off for all of solve.js's work, as the
// house baseline does; set before the import so the flag covers it.
setFlagsFromString('--no-incremental-marking');

const here = dirname(fileURLToPath(import.meta.url));
const { run } = await import(join(here, 'solve.js'));

const inputDir = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const cases = JSON.parse(readFileSync(join(inputDir, 'cases.json'), 'utf8'));
const answers = new Array(cases.length);
for (let i = 0; i < cases.length; i++) answers[i] = run(cases[i].input);

mkdirSync(outputDir, { recursive: true });
writeFileSync(join(outputDir, 'answers.json'), JSON.stringify(answers));
