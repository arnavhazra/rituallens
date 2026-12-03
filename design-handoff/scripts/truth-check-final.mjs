import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = resolve('design-handoff/final');
const manifest = JSON.parse(await readFile(resolve(root, 'manifest.json'), 'utf8'));
const files = new Map();
for (const screen of manifest) files.set(screen.slug, await readFile(resolve(root, `${screen.slug}.html`), 'utf8'));

const checks = [];
function check(id, slug, pass, detail) { checks.push({ id, slug, pass: Boolean(pass), detail }); }
function has(slug, text) { return files.get(slug)?.includes(text); }
function no(slug, text) { return !files.get(slug)?.includes(text); }

check('coverage-26-screens', 'batch', manifest.length === 26, `manifest contains ${manifest.length} screens`);
check('capture-ready-title', 'capture-ready', has('capture-ready','Capture a safe sample'));
check('capture-ready-primary', 'capture-ready', has('capture-ready','Run 12-second demo'));
check('capture-ready-demo-sequence', 'capture-ready', ['NetSuite review invoice','Slack procurement question','Excel currency check','NetSuite approve bill'].every(x=>has('capture-ready',x)));
check('capture-ready-invoice', 'capture-ready', has('capture-ready','INV-3197'));
check('capture-running-progress', 'capture-running', has('capture-running','6 of 12 seconds'));
check('capture-running-synthetic', 'capture-running', has('capture-running','synthetic replay'));
check('capture-running-controls', 'capture-running', has('capture-running','Pause demo') && has('capture-running','Stop demo'));
check('capture-privacy-count', 'capture-privacy', has('capture-privacy','3 of 9 demo actions shown'));
check('capture-privacy-tokens-simplified', 'capture-privacy', has('capture-privacy','Simplified readable tokens'));
check('capture-privacy-no-plaintext-outbound', 'capture-privacy', has('capture-privacy','[invoice]') && has('capture-privacy','[purchase order]') && has('capture-privacy','[amount range]'));
check('capture-pending-uncertainty-free', 'capture-saving-pending', has('capture-saving-pending','Keep this tab open') && no('capture-saving-pending','save succeeded'));
check('capture-success-confirmed', 'capture-save-success', has('capture-save-success','server confirmed the save') && has('capture-save-success','simplified readable tokens'));
check('capture-failure-honest', 'capture-saving-failed', has('capture-saving-failed','Could not confirm the save') && has('capture-saving-failed','Retry saving') && has('capture-saving-failed','Back to review') && no('capture-saving-failed','Nothing was sent'));
check('capture-paused-controls', 'capture-paused', has('capture-paused','Sample replay paused') && has('capture-paused','Resume demo') && has('capture-paused','Stop demo'));
check('capture-import-error-recovery', 'capture-import-error', has('capture-import-error','Import sample demo activity') || has('capture-import-error','Run 12-second demo'));
check('workflows-empty-next-step', 'workflows-empty', has('workflows-empty','No workflows yet') && has('workflows-empty','Run invoice demo'));
check('workflows-loading-honest', 'workflows-loading', has('workflows-loading','Loading saved workflows'));
check('workflows-load-failure-retry', 'workflows-load-failed', has('workflows-load-failed','Try loading workflows again') || has('workflows-load-failed','Retry'));
check('workflows-truthful-stats', 'workflows-populated', has('workflows-populated','12 sessions') && has('workflows-populated','8m 27s') && has('workflows-populated','3.5h/week'));
check('workflows-no-invented-side-counts', 'workflows-populated', has('workflows-populated','Vendor onboarding') && has('workflows-populated','Chargeback triage'));
check('automation-human-approval', 'automation-plan', has('automation-plan','Final approval remains with a person') || has('automation-plan','Person decides'));
check('automation-no-execution', 'automation-plan', has('automation-plan','does not execute payments or change connected apps') && no('automation-plan','Deploy automation'));
check('automation-estimate', 'automation-plan', has('automation-plan','up to 3.5h/week'));
check('stitching-human-terms', 'stitching-comparison', has('stitching-comparison','Time-only') && has('stitching-comparison','Context-aware') && no('stitching-comparison','naive') && no('stitching-comparison','hybrid'));
check('stitching-synthetic-caveat', 'stitching-comparison', has('stitching-comparison','Synthetic demo results only') || has('stitching-comparison','not exact benchmark output'));
check('stitching-failed-stale', 'stitching-failed', has('stitching-failed','previous run') && has('stitching-failed','Retry comparison'));
check('quality-unrun-pending', 'quality-unrun', has('quality-unrun','No check run') || has('quality-unrun','No quality check'));
check('quality-pass-exact-benchmark', 'quality-pass', ['93.3%','53.9%','39.5 percentage points','2 Dec 2026 17:00 UTC'].every(x=>has('quality-pass',x)));
check('quality-pass-scope', 'quality-pass', has('quality-pass','do not certify production privacy or accuracy'));
check('quality-regression-labeled', 'quality-regression', has('quality-regression','Illustrative failing example') && has('quality-regression','not a saved benchmark result'));
check('quality-load-failed-no-fake-results', 'quality-load-failed', has('quality-load-failed','No quality results shown'));
check('expanded-sql-example', 'stitching-sql-expanded', has('stitching-sql-expanded','Time-only grouping excerpt'));
check('quality-technical-expanded-copy', 'quality-technical-expanded', has('quality-technical-expanded','Advanced benchmark details are available below'));
check('batch-no-forbidden-copy', 'batch', [...files.values()].every(s => !/Deploy automation|NEVER|production certified|nothing was sent/i.test(s)));

const failed = checks.filter(c => !c.pass);
const result = { total: checks.length, passed: checks.length - failed.length, failed: failed.length, checks };
await writeFile(resolve(root, 'truth-check.json'), JSON.stringify(result, null, 2));
console.log(`truth checks: ${result.passed}/${result.total} passed`);
if (failed.length) {
  console.log(failed.map(x => `${x.id} (${x.slug})`).join('\n'));
  process.exitCode = 1;
}
