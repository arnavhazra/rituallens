# RitualLens redesign execution handoff packet

## 0. Copy/paste brief for the new cloud chat

> You are taking over the RitualLens desktop redesign implementation. Read `design-handoff/HANDOFF_PACKET.md` first, then `design-handoff/FINAL_ACCEPTANCE_REPORT.md`, `design-handoff/PRODUCT_TRUTH.md`, and the accepted HTML/screenshots in `design-handoff/final/`. Implement the accepted desktop design system in the existing Next.js app without weakening the working privacy, ingestion, stitching, workflow, automation, or evaluation functionality. Do not copy Stitch HTML wholesale; translate it into production React/Next/Tailwind components and wire it to the real APIs. Preserve exact accepted copy and product-truth constraints unless live data requires dynamic substitution. Work route-by-route, verify continuously, and finish only when the production gates in this packet pass. Do not deploy without explicit user approval.

---

## 1. Mission and non-negotiable outcome

RitualLens is a privacy-first desktop process-intelligence product. The current live app is functional, but the UI must feel like a polished, battle-tested enterprise product while remaining understandable to a careful 15-year-old.

The redesign target is already accepted:

- **Batch score: 97/100 — PASS**
- **26/26 screens passing**
- **Minimum individual screen score: 95/100**
- **Zero unresolved blockers or major issues**
- Scope: **desktop-only design target**
- Primary viewport: **1440×900**
- Resilience viewports: **1280×800 and 1024×768**

Your job is not to redesign again. Your job is to implement this accepted target faithfully in the real app and prove it with objective checks.

Success means:

1. The four product routes (`/agent`, `/rituals`, `/pipeline`, `/evals`) visually and behaviorally implement the accepted desktop target.
2. Existing product functionality and privacy guarantees remain intact.
3. All loading, empty, error, success, uncertainty, expanded, and dialog states are represented honestly.
4. No fake metrics, placeholder actions, overclaiming, hidden destructive behavior, or AI-dashboard slop is introduced.
5. All production gates pass before deployment is even considered.

---

## 2. Canonical artifacts

Use these files as the source of truth. They are intentionally copied into `design-handoff/` because `.stitch/` is gitignored and is not durable.

| Artifact | Purpose |
|---|---|
| `design-handoff/HANDOFF_PACKET.md` | This execution plan. Read first. |
| `design-handoff/FINAL_ACCEPTANCE_REPORT.md` | Formal 26-screen acceptance evidence, scores, waivers, and notes. |
| `design-handoff/DESIGN_REVIEW_RUBRIC.md` | Full desktop-only 100-point individual/batch rubric and production gate. |
| `design-handoff/PRODUCT_TRUTH.md` | Product facts that must not be contradicted. |
| `design-handoff/final/*.html` | Accepted interactive HTML design targets. Use for structure, copy, state, and accessibility behavior. |
| `design-handoff/final/*.png` | Rendered visual references. Do not implement from PNGs alone. |
| `design-handoff/final/manifest.json` | Canonical list of the 26 accepted states. |
| `design-handoff/final/audit.json` | Passing DOM/viewport audit evidence for the prototypes. |
| `design-handoff/final/truth-check.json` | Passing static product-truth checks for the prototypes. |
| `design-handoff/final/index.html` | Review index for all accepted screens. |
| `design-handoff/scripts/audit-final.mjs` | Reference audit script used on the prototypes; adapt its checks for production. |
| `design-handoff/scripts/truth-check-final.mjs` | Reference truth-check script; adapt useful checks for production. |

To view the design target locally:

```bash
cd design-handoff/final
python3 -m http.server 8026
# open http://127.0.0.1:8026/
```

---

## 3. Critical implementation rule: translate, do not paste

Do **not** paste the exported Stitch HTML into the app wholesale. The Stitch files contain generated Tailwind CSS, CDN font/icon references, and static prototype scripting. They are specifications, not production components.

Use them for:

- exact user-facing copy;
- layout hierarchy and spacing relationships;
- state names and state transitions;
- control hierarchy;
- accessibility behavior;
- disclosures and dialog behavior;
- truthful terminology;
- visual references.

Implement using the existing app stack:

- Next.js 15 / React 19
- Tailwind CSS v4
- existing `src/components/Shell.tsx`
- existing `src/components/AccessibleDialog.tsx`
- existing engine/API behavior in `src/engine/`, `src/server/`, and `src/app/api/`

Do not add a dependency just because the prototype uses it. In particular, do not rely on the prototype's remote Material Symbols font as-is. Either implement a small internal inline-SVG icon component or deliberately add one well-maintained icon package after checking project conventions.

---

## 4. Existing app facts

### Stack and scripts

From `package.json`:

```bash
pnpm dev
pnpm build
pnpm lint
pnpm typecheck
pnpm test
pnpm db:setup
pnpm seed
pnpm eval:ci
pnpm smoke
```

Node engine: `22.x`. CI currently uses Node 24; do not change this unless necessary.

### Routes

| Route | Product area |
|---|---|
| `/agent` | Capture |
| `/rituals` | Workflows |
| `/pipeline` | Stitching |
| `/evals` | Quality |

### Important existing files

| File | Role |
|---|---|
| `src/components/Shell.tsx` | Shared app shell/navigation/help/settings. |
| `src/components/AccessibleDialog.tsx` | Accessible modal primitive with focus trap/Escape/focus return. |
| `src/components/ArchitectureDrawer.tsx` | Detailed plain-English architecture explanation. |
| `src/components/DfgView.tsx` | Workflow process map visualization. |
| `src/app/agent/page.tsx` | Capture replay/privacy/ingest implementation. |
| `src/app/rituals/page.tsx` | Workflow map, SOP, automation blueprint UI. |
| `src/app/pipeline/page.tsx` | Stitching/sessionization comparison UI. |
| `src/app/evals/page.tsx` | Benchmark/evaluation UI. |
| `src/engine/privacy.ts` | Deterministic scrubber and residual-PII audit. |
| `src/app/api/ingest/events/route.ts` | Server ingestion and hard residual-PII rejection. |
| `src/app/api/bootstrap/route.ts` | Bootstrap data for workflows/overview. |
| `src/app/api/sessionize/route.ts` | Stitching/sessionization comparison. |
| `src/app/api/evals/run/route.ts` | Evaluation execution. |
| `.github/workflows/eval-gate.yml` | CI quality/privacy regression gates. |
| `e2e/smoke.spec.ts` | Existing Playwright smoke tests. |
| `e2e/privacy-boundary.spec.ts` | Important outbound-PII interception test. |

### Environment

Copy `.env.example` to `.env.local` as needed.

Required:

- `DATABASE_URL` — Neon Postgres with pgvector.

Optional:

- `OPENROUTER_API_KEY` — server-side AI fallback; BYOK is also supported in the UI.

Never print or commit real secret values.

---

## 5. Accepted visual system

The accepted prototypes use a restrained dark enterprise visual language. Translate it into the existing Tailwind token system rather than introducing a parallel one.

Core colors observed in the accepted HTML:

| Token role | Value |
|---|---|
| App background / obsidian | `#071014` |
| Panel | `#0D1B22` |
| Elevated panel | `#11222B` |
| Border | `#243842` |
| Primary text | `#F2F7F7` |
| Secondary text | `#9DB0B5` |
| Primary accent / telemetry cyan | `#42D6CA` |

Existing app tokens in `src/app/globals.css` are already close:

- `--color-obsidian: #071014`
- `--color-surface: #0d1b22`
- `--color-edge: #243842`
- `--color-ink: #f2f7f7`
- `--color-muted: #adc0c4`
- `--color-telemetry: #42d6ca`

Use the existing token names where possible. If secondary text needs to be closer to the target, adjust `--color-muted` carefully rather than adding ad-hoc hex values everywhere.

Visual characteristics to preserve:

- quiet dark panels with thin borders;
- compact but comfortable desktop density;
- clear 30px-ish page titles and plain-language subtitles;
- one obvious filled primary action per state;
- secondary actions visibly button-like, not plain ambiguous text;
- no unnecessary gradients, glows, decorative blobs, stock imagery, or fake analytics chrome;
- visible focus rings using telemetry cyan;
- controls generally at least 40–44px high;
- progress indicators visible and honest.

---

## 6. Canonical screen/state map

Implement the following states. The static prototype files are in `design-handoff/final/`.

### Capture `/agent`

| Slug | State |
|---|---|
| `capture-ready` | Ready/start |
| `capture-running` | Demo running |
| `capture-paused` | Demo paused |
| `capture-privacy` | Privacy review before save |
| `capture-saving-pending` | Save pending |
| `capture-save-success` | Server-confirmed save success |
| `capture-saving-failed` | Save uncertainty/failure |
| `capture-import-error` | Import/file error |

Important copy/behavior examples:

- H1 ready/running/paused: `Capture a safe sample`
- Primary ready CTA: `Run 12-second demo`
- Running controls: `Pause demo`, `Stop demo`
- Paused controls: `Resume demo`, `Stop demo`
- Privacy H1: `Review what will be sent`
- Privacy primary: `Save sample and view workflow`
- Pending: `Saving sample…`, with a visible indeterminate/pending treatment
- Failure: `Retry saving`, `Back to review`; do not claim nothing was sent
- Success must only say confirmed when the server actually confirmed it

### Workflows `/rituals`

| Slug | State |
|---|---|
| `workflows-loading` | Loading saved workflows |
| `workflows-empty` | No workflows yet |
| `workflows-load-failed` | Load failure with retry |
| `workflows-populated` | Populated process map |
| `automation-plan` | Automation-plan detail |

Important copy/behavior examples:

- Empty: `No workflows yet`, primary `Run invoice demo`
- Load failure: `Try loading again` and secondary demo path
- Populated H1 for the selected invoice workflow: `Invoice reconciliation`
- Automation plan H1: `Invoice automation plan`
- Primary automation action: `Download draft plan`
- No `Deploy automation` control may exist

### Stitching `/pipeline`

| Slug | State |
|---|---|
| `stitching-comparison` | Comparison/example and pre-run explanatory surface |
| `stitching-running` | Comparison running |
| `stitching-failed` | Failure with stale previous result |
| `stitching-settings-expanded` | Comparison settings expanded |
| `stitching-sql-expanded` | Example SQL excerpt expanded |

There is a conscious design waiver for a separate blank Stitching unrun artboard: `stitching-comparison` serves as the pre-run explanatory/example surface.

Important copy/behavior examples:

- H1: `Compare workflow grouping`
- Primary: `Compare methods`
- Running: `Comparing…`
- Failure: `Retry comparison`
- Use `Time-only` and `Context-aware`, not `naive` and `hybrid`, in operator-facing copy
- SQL/settings are technical details inside disclosures, not primary content

### Quality `/evals`

| Slug | State |
|---|---|
| `quality-unrun` | No check run yet |
| `quality-running` | Check running |
| `quality-pass` | Passing saved benchmark |
| `quality-regression` | Failing/regression example |
| `quality-load-failed` | Results load failure |
| `quality-technical-expanded` | Technical metrics expanded |
| `quality-run-history-expanded` | Previous/compare runs expanded |

Important copy/behavior examples:

- H1: `Check workflow quality`
- Unrun primary: `Run quality check`
- Passing state primary: `Run a new check`
- Regression primary: `Run a new check`
- Load failure: `Try loading results again`, secondary `Run quality check`
- Do not show fake/partial results when loading fails

### Global shell

| Slug | State |
|---|---|
| `help-dialog-open` | Help dialog open |

Required shell behavior:

- correct active nav on every route;
- `Demo data` treatment consistent;
- Help opens a modal;
- focus moves into modal;
- Escape closes it;
- focus returns to the Help control;
- skip link exists and works;
- all controls have accessible names.

---

## 7. Product truth that must not regress

Read `PRODUCT_TRUTH.md` in full. These are the highest-risk facts:

### Capture replay truth

The browser demo is synthetic and does not record the user's desktop. The exact replay is a 9-action invoice flow involving NetSuite, Slack, and Excel. Do not invent different invoice numbers, apps, amounts, or workflow names.

The demo includes sensitive values in the local/raw teaching examples, but outbound/cleaned examples must not expose them.

### Privacy truth

The deterministic scrubber redacts detected invoice IDs, PO IDs, amounts, tax IDs, bank accounts, emails, payment cards, phone numbers, SSNs, IPs, and titled person names.

Operator-facing examples may use readable labels such as `[invoice]`, `[purchase order]`, `[amount range]`, `[tax id]`, and `[bank account]`, but must make clear these are simplified readable representations of exact hashed tokens available in technical details.

Do not show `INV-3197`, `PO-2210`, amounts, EIN, or IBAN in outbound/cleaned examples.

Company names such as Acme Industrial are not currently always redacted by the deterministic scrubber; do not claim company names are always removed.

### Workflow truth

For the AP invoice workflow, frozen demo values used in the accepted screens are:

- `12 observed sessions`
- average duration `507 seconds` / `8m 27s`
- estimated recoverable time `3.5h/week`
- automation fit `74%`

These are design-target facts frozen from the demo tenant. In production UI, render live values dynamically from `/api/bootstrap`; do not hardcode them as current truth.

### Automation truth

The automation plan is a draft proposal only. RitualLens does not execute it automatically.

- No `Deploy automation` action.
- No payment execution implication.
- Human approval remains explicit.
- Rollback language must stay specific; do not promise universal rollback.

### Benchmark truth

The passing saved benchmark values used in the accepted design are:

- context-aware grouping score: `93.3%`
- time-only grouping score: `53.9%`
- improvement: `39.5 percentage points`
- private detail leakage: `0%`
- latest frozen design run: `2 Dec 2026 17:00 UTC`

Meaning: compares rebuilt workflow grouping with known answers in the synthetic benchmark. It is **not** a task-completion rate and **not** production certification.

Regression gates:

- private detail leakage must be `0%`
- context-aware grouping score must be at least `80%`
- improvement over time-only must exceed `15 percentage points`

Use `percentage points`, not `%`, for improvement.

### Stitching truth

Use RitualLens invoice actions and apps: NetSuite, Excel, Slack, Outlook where relevant. Do not use unrelated invoice `#4082`, Email → PDF viewer → Ledger → Bank portal, fake exact wall-clock values, or fake six-minute pause examples.

A simplified lane comparison is acceptable only if clearly labelled as illustrative, not exact benchmark output.

Do not claim context-aware always produces fewer pieces. It can produce different or even more pieces when it correctly separates distinct invoices.

---

## 8. Implementation strategy

Implement in vertical slices. Do not attempt a single giant UI rewrite.

### Phase 0 — baseline and safety

1. Confirm the repo is clean or identify unrelated user changes.
2. Create a working branch if appropriate.
3. Run baseline checks if environment permits:
   ```bash
   pnpm lint
   pnpm typecheck
   pnpm test
   pnpm build
   ```
4. Inventory existing interactions before changing pages. Do not accidentally delete:
   - replay/privacy scrub behavior;
   - import paths;
   - ingest/server rejection;
   - workflow graph inspection;
   - SOP/blueprint export;
   - stitching comparison;
   - eval execution/history;
   - BYOK behavior;
   - privacy boundary tests.

### Phase 1 — shared shell and primitives

Implement first because every route depends on it.

Required work:

- Update `Shell.tsx` to match accepted desktop shell:
  - product mark/name;
  - Capture/Workflows/Stitching/Quality ordering;
  - correct `aria-current` behavior;
  - Demo data treatment;
  - Help control;
  - no placeholder links;
  - no ambiguous icon-only controls.
- Keep or deliberately simplify BYOK/settings. If retained, it must look intentional and match the design system; if moved behind Help/advanced disclosure, preserve the capability.
- Implement accepted Help modal behavior using `AccessibleDialog`:
  - modal opens from Help;
  - initial focus inside;
  - focus trap;
  - Escape closes;
  - overlay close if consistent with existing primitive;
  - focus returns to Help.
- Create/refine reusable primitives instead of duplicating markup:
  - `Button` variants: primary, secondary, destructive/quiet as needed;
  - `Panel`;
  - `Badge`/status pill;
  - `PageHeader`;
  - `StatePanel` for empty/loading/error;
  - `Progress`/indeterminate progress;
  - `Disclosure` with correct `aria-expanded`/`aria-controls` behavior.
- Keep accessibility visible: focus rings, semantic headings, labelled controls, skip link.

Do not remove the detailed architecture content carelessly. The accepted target uses a concise Help modal. If the richer architecture content is valuable, preserve it as secondary/detail content or a clearly linked deeper explanation, but do not overload the first Help modal.

### Phase 2 — Capture `/agent`

Use the eight accepted Capture states.

Implementation requirements:

- Preserve the real replay engine and privacy scrubber integration in `src/app/agent/page.tsx`.
- Rebuild the page layout/hierarchy around the accepted primary journey:
  1. run demo;
  2. review privacy;
  3. save;
  4. view workflow.
- Keep the fact that this is synthetic browser demo activity clear.
- Implement run/pause/resume/stop behavior with truthful state.
- Stop confirmation must actually work and return focus correctly if implemented as a confirmation dialog.
- Review-privacy state must use real scrubber output or a clearly labelled simplified rendering of it.
- Pending state must not imply success.
- Success state must appear only after server confirmation.
- Failure state must say the save could not be confirmed and preserve review context. Never say “nothing was sent” after a network failure.
- Import error state must provide clear recovery actions.
- Advanced diagnostics may remain only if truthful and visually subordinate. Do not let them overwhelm the primary journey.

Important: existing copy/tests currently refer to `Start 12-second demo`; accepted target copy is `Run 12-second demo`. Update tests intentionally rather than preserving obsolete copy.

### Phase 3 — Workflows `/rituals` + automation plan

Use the five accepted Workflows/automation states.

Implementation requirements:

- Preserve live data loading from `/api/bootstrap`.
- Implement loading, empty, and failure states as first-class states rather than incidental text.
- Populated state should make the selected invoice workflow understandable quickly:
  - workflow title;
  - truthful observed-session count;
  - average duration;
  - recoverable-time estimate labelled as an estimate;
  - automation fit;
  - main path/detour visibility.
- Preserve graph/evidence inspectability, but simplify presentation using the accepted hierarchy.
- Do not invent counts for secondary workflows. Use live data or omit row-level metrics.
- Automation plan must read as a draft proposal:
  - deterministic read-only fetch;
  - deterministic matching with tolerance;
  - computation-only currency adjustment;
  - human approval gate;
  - explicit human-review conditions;
  - no deployment or payment execution action.
- `Download draft plan` should download real plan/guide content if available. Do not make it decorative.

### Phase 4 — Stitching `/pipeline`

Use the five accepted Stitching states.

Implementation requirements:

- Keep the page focused on the operator question: why context-aware grouping reconnects interrupted work better than time-only grouping.
- Use plain-language `Time-only` and `Context-aware` labels.
- Implement visible running progress; do not fake completion.
- Failure state must identify stale results as previous results, not current truth.
- Settings and SQL belong in accessible expanded disclosures.
- SQL can remain dense, but it must be real and contained in technical detail UI.
- Preserve actual `/api/sessionize` behavior.
- Clearly label simplified lane comparisons as illustrative examples, not exact benchmark output.

### Phase 5 — Quality `/evals`

Use the seven accepted Quality states.

Implementation requirements:

- Preserve `/api/evals/run` behavior and regression gates.
- Unrun state must explain what the check proves before running it.
- Running state must not display fake partial results.
- Passing state must use real latest saved/run values dynamically where possible.
- Regression state must be clearly labelled if it is illustrative rather than a saved benchmark result.
- Load failure must not show fake or stale data as current.
- Technical metrics and run history belong in disclosures.
- Always use `percentage points` for improvement.
- Preserve scope language: benchmark does not certify production privacy or accuracy.

### Phase 6 — cross-route consistency and polish

After all routes are implemented:

- Normalize copy and terminology across routes.
- Use one button hierarchy and spacing system.
- Ensure shell nav state is correct everywhere.
- Remove obsolete tour/modal/copy fragments that conflict with the new model.
- Do not leave hidden placeholder actions.
- Check 1440×900 first, then 1280×800 and 1024×768.
- Do not optimize for phone sizes; desktop-only acceptance means mobile layout is out of scope, but do not introduce accessibility regressions.

---

## 9. Required production verification

### Static and unit gates

Run and fix until passing:

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

### Data/evaluation gates

With a valid `DATABASE_URL`:

```bash
pnpm db:setup
pnpm seed
pnpm eval:ci
```

CI must preserve these gates:

- fail if `pii_leakage_rate > 0`
- fail if `hybrid_bcubed_f1 < 0.80`
- fail if `hybrid_bcubed_f1 <= naive_bcubed_f1 + 0.15`

Do not weaken these gates to make the redesign pass.

### Browser smoke gates

```bash
pnpm smoke
```

Update existing tests where copy legitimately changed, but do not delete assertions just because the UI changed.

Preserve and extend `e2e/privacy-boundary.spec.ts`. It intercepts outbound API requests during replay and asserts zero raw PII leakage. This is a critical product guarantee.

### Add a production design-acceptance Playwright suite

Create something like `e2e/design-acceptance.spec.ts`. It should verify the real app, not the prototypes.

Minimum assertions:

1. Each route has exactly correct active nav.
2. No horizontal overflow at 1440×900, 1280×800, and 1024×768.
3. No links with missing/`#` hrefs.
4. No unnamed buttons/links/inputs.
5. No visible primary control shorter than 40px.
6. No browser console/page errors.
7. Skip link exists.
8. Help modal:
   - opens;
   - moves focus inside;
   - traps Tab;
   - closes on Escape;
   - returns focus.
9. Capture:
   - ready CTA visible;
   - run/pause/resume/stop state transitions;
   - privacy review before save;
   - no plaintext sensitive identifiers in outbound/cleaned example text;
   - save success only after confirmed response;
   - failure copy does not claim nothing was sent.
10. Workflows:
    - loading, empty, failure, populated, and automation-plan states can be reached or tested with route interception;
    - no `Deploy automation` text/control.
11. Stitching:
    - uses `Time-only`/`Context-aware`;
    - disclosure expands/collapses with correct ARIA state;
    - failure state marks stale results as previous.
12. Quality:
    - unrun/running/pass/load-failure states are honest;
    - uses `percentage points`;
    - does not claim production certification.

Use Playwright route interception (`page.route`) to force loading/error states deterministically instead of relying on timing or mutating real data.

### Optional visual comparison

The accepted PNGs can be used as visual oracle references, but exact pixel-perfect matching is not required because production uses live data and real components. Prioritize hierarchy, spacing, copy, state behavior, and product truth over pixel identity.

---

## 10. Product behavior must remain truthful

Do not introduce any of the following:

- `Deploy automation`
- payment execution or connected-app mutation controls
- production-certified privacy/accuracy claims
- fake benchmark runs or fake live values
- placeholder links/buttons
- claims that company names are always redacted
- claims that context-aware stitching always produces fewer pieces
- claims that network failure means nothing was sent
- raw sensitive identifiers in cleaned/outbound examples
- decorative filler to hide empty states
- generic AI-dashboard language such as “AI-powered insights” unless it describes a real mechanism precisely

---

## 11. Deployment boundary

The accepted screens are **design implementation targets only**. They do not authorize deployment.

Before deploying to `rituallens.vercel.app`:

1. All local gates above pass.
2. CI/eval gates pass.
3. Production smoke/browser verification passes.
4. The user explicitly approves deployment.

If using Vercel tooling or MCP, inspect the current project/environment rather than guessing IDs. Never print secrets. If deployment protection blocks browser checks, use the approved Vercel trusted-access methods rather than bypassing protection.

---

## 12. Practical warnings for the implementer

1. **Do not hardcode frozen design facts as live truth.** The exact benchmark/workflow values in the accepted screens are frozen examples. Production must render live values where the API provides them.
2. **Do not delete complexity blindly.** Some current UI is dense because it exposes real evidence. Move complexity into progressive disclosure rather than removing product capability.
3. **Do not be seduced by static screenshot beauty.** The accepted screens passed because of copy, state honesty, accessibility behavior, and product truth—not just visuals.
4. **Preserve the privacy boundary.** The server hard-rejects residual raw PII and the e2e privacy test intercepts outbound requests. Any regression here is a release blocker.
5. **Use the HTML prototypes as specifications.** PNGs alone are insufficient.
6. **The project is desktop-only for this redesign.** Do not spend time creating a mobile marketing-style responsive version.
7. **Do not use Stitch again unless explicitly asked.** The design set is final; implementation fidelity is now the job.

---

## 13. Definition of done

The implementation is complete only when all are true:

- [ ] Shared shell and primitives match the accepted design language.
- [ ] `/agent` implements all Capture states and preserves privacy/ingest behavior.
- [ ] `/rituals` implements all Workflow states and the draft automation-plan truth.
- [ ] `/pipeline` implements all Stitching states and truthful comparison framing.
- [ ] `/evals` implements all Quality states and truthful benchmark framing.
- [ ] Help modal and disclosures pass keyboard/focus behavior checks.
- [ ] No placeholder links, unnamed controls, horizontal overflow, or console errors at the three desktop viewports.
- [ ] `pnpm lint` passes.
- [ ] `pnpm typecheck` passes.
- [ ] `pnpm test` passes.
- [ ] `pnpm build` passes.
- [ ] `pnpm eval:ci` passes with unweakened regression gates.
- [ ] `pnpm smoke` passes.
- [ ] New production design-acceptance e2e checks pass.
- [ ] Privacy boundary e2e passes with zero raw PII outbound.
- [ ] User has reviewed the implementation before any deployment.

---

## 14. Transfer note

The original `.stitch/` directory is gitignored. This `design-handoff/` directory is the durable copy intended for the next chat. Before starting the cloud chat, ensure this directory is available to it—normally by committing and pushing it with the repo, or by otherwise attaching/uploading the directory if the cloud chat does not share this working tree.
