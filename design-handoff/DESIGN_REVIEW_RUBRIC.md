# RitualLens desktop design review rubric

This rubric decides whether a RitualLens screen, and then the whole screen batch, is **design-ready**. It is derived from the user's goals, `.stitch/UX_HANDOFF.md`, `.stitch/DESIGN.md`, `.stitch/SITE.md`, the applicable anti-slop/copy/accessibility parts of `Leonxlnx/taste-skill`, and the actual product behavior in `src/`.

It is not a generic website rubric. RitualLens is a **desktop-first operational product**, not a marketing site.

## 0. Controlling decisions and conflicts

1. **Desktop-only.** `.stitch/UX_HANDOFF.md` is controlling: do not design, score, or prioritize mobile screens. The older `.stitch/SITE.md` line calling mobile a review surface is superseded for this redesign.
2. **Primary review size:** 1440×900.
3. **Desktop resilience sizes:** 1280×800 and 1024×768. These are checked for overflow, overlap, illegibility, and unusable controls, not for a separate responsive design.
4. **No phone gates.** Do not apply taste-skill's 390px/320px mobile layout, full-screen mobile menu, or mobile tap-layout requirements.
5. **No marketing-site requirements.** Do not require heroes, photography, award-site moments, scroll animation, shaders, or decorative visual scenes. Apply taste-skill only where it reinforces plain copy, real product evidence, consistency, accessibility, working controls, and anti-slop craft.
6. **Product truth outranks visual preference.** If a screen looks good but misstates what RitualLens does, it fails.
7. **The accepted screens are implementation targets.** They are not optional inspiration. Once accepted, the app should be synchronized page by page while preserving verified behavior.

## 1. Evidence rules

Evidence classes:

- **V — visual:** screenshot inspection at desktop sizes.
- **D — DOM:** static HTML semantics, labels, links, roles, control sizes, console errors.
- **B — prototype behavior:** keyboard operation, dialog behavior, expandable disclosures, focus movement in the HTML prototype.
- **P — production behavior:** real Next.js implementation, backend behavior, database writes, evaluation gates, smoke tests.

Current Stitch pass may approve **V+D+B design targets only**. It must not claim production readiness. Production readiness requires the full implementation verification suite separately.

A vision model may assist review, but it is advisory. Every material deduction must be verified against the screenshot, HTML, or product source. Do not accept hallucinated complaints about invisible states, incorrect font sizes inferred from pixels, or impossible interaction claims.

Severity:

- **Blocker:** automatic fail regardless of score.
- **Major:** meaningfully harms trust, clarity, usability, accessibility, or product truth; must be fixed before approval unless explicitly waived.
- **Minor:** polish or consistency issue; may be accepted only if few, non-repeated, and not in the primary path.
- **Note:** observation or implementation requirement, not a design deduction.

Deduction guide within each category:

- minor: −1 to −2 category points
- major: −3 to −6 category points
- blocker: screen fails regardless of points

Do not double-count the same issue in multiple categories. Count it where the user impact is strongest, then reference it elsewhere if needed.

## 2. Hard blockers for every screen

Any one of these fails the screen:

1. Wrong screen, wrong state, or wrong active navigation item.
2. No clear next action on a screen whose purpose requires one.
3. Primary action absent from the first 1440×900 viewport without a deliberate reason.
4. Invents operational facts, customer proof, production outcomes, benchmark meaning, workflow counts, invoice identities, timestamps, integrations, or backend behavior.
5. Uses placeholder data when real product/demo data exists.
6. Shows raw sensitive details in the outbound/cleaned examples.
7. Misrepresents the privacy pipeline, redaction behavior, save behavior, network certainty, or server-side validation.
8. Makes an unscoped absolute claim such as “all private data is always removed,” “never uploaded,” or “production privacy certified.”
9. Claims an uncertain network operation definitely succeeded, definitely failed server-side, or “nothing was sent” when the client cannot know.
10. Offers a fake `Deploy automation`, payment execution, connected-app mutation, or production write action.
11. Removes human approval from payment or implies approval is automatic.
12. Uses decorative gradients, glow, glassmorphism, sparkles, emoji, stock imagery, avatars, fake notifications, or generic AI-dashboard ornamentation.
13. Illegible, overlapping, clipped, or horizontally overflowing core content at 1440×900.
14. Mobile-first or phone-shaped layout decisions.
15. Keyboard users cannot reach the primary flow in the interactive prototype, focus is invisible, or an overlay traps focus incorrectly.
16. Raw SQL, embeddings, telemetry jargon, or implementation detail competes with the core task instead of sitting behind disclosure.
17. Destructive or consequential action lacks explicit confirmation or a clear undo/cancel path.
18. The visual state contradicts its own copy, such as “paused” before anything started or “no results” beside visible results.

## 3. Individual screen score — 100 points

### A. Product truth and factual integrity — 18 points

- 5 pts — Uses the real RitualLens demo entities, applications, workflow sequence, benchmark meaning, and redaction semantics.
- 4 pts — No invented facts, counts, times, contacts, companies, invoice numbers, or production outcomes.
- 4 pts — Claims are correctly scoped to synthetic data, saved runs, local processing, or server confirmation.
- 3 pts — Uses product-approved concepts: Capture, Workflows, Stitching, Quality; time-only; context-aware; desktop activity; collect/review/stitch/check/automate.
- 2 pts — Does not pretend prototype actions complete backend work or mutate connected apps.

### B. Purpose, task flow, and next-action clarity — 14 points

- 3 pts — Screen purpose can be explained in one sentence by a non-engineer.
- 4 pts — Exactly one visually dominant primary action when action is required.
- 3 pts — Primary action is visible in the first 1440×900 viewport.
- 2 pts — The consequence of the primary action is clear before clicking.
- 2 pts — Advanced proof and technical detail are available but subordinate.

### C. Copy clarity, voice, and comprehension — 12 points

- 3 pts — A smart 15-year-old can understand primary labels and state copy without a glossary.
- 2 pts — Buttons use verb + object where practical.
- 2 pts — Copy uses approved plain vocabulary and avoids telemetry/sessionization jargon.
- 2 pts — Empty, loading, error, pending, stale, and success copy says what happened and what to do next.
- 2 pts — Tone is calm, specific, human, and enterprise-appropriate.
- 1 pt — Copy is internally consistent; repeated facts use the same wording.

### D. Visual hierarchy, layout, and scanability — 12 points

- 3 pts — Clear scanning order: title/context, action, evidence, supporting detail.
- 2 pts — Strong alignment with equal content edges inside the desktop container.
- 2 pts — Spacing rhythm feels deliberate; no cramped sections or unexplained dead zones.
- 2 pts — Density is appropriate: enough evidence without competing panels or dashboard clutter.
- 2 pts — Diagrams/tables/lists are readable and explain relationships visually.
- 1 pt — First viewport composition is balanced and does not push key evidence needlessly downward.

### E. RitualLens design-system execution — 10 points

- 2 pts — Correct color roles: ink/slate surfaces, cyan for primary/selection, amber for caution/detour, green for pass, red only for real failure/destructive states.
- 2 pts — Inter typography, sentence-case titles, restrained scale, mono only for exact technical artifacts.
- 2 pts — Panels, borders, radius, elevation, and separators match the documented system.
- 2 pts — Primary/secondary/disabled control styling is consistent and controls are at least 40–44px high in the target implementation.
- 1 pt — Icons are sparse, meaningful, and never decorative noise.
- 1 pt — Motion is restrained; no shimmer/looping decoration; loading remains calm.

### F. State honesty and state-specific completeness — 10 points

- 3 pts — Visual state matches the named state exactly.
- 3 pts — State content answers the user's real question in that moment.
- 2 pts — The before/after or prior/current relationship is clear where applicable.
- 2 pts — Async state, uncertainty, progress, stale data, and pending work are represented honestly.

### G. Accessibility and interaction design — 12 points

- 2 pts — Semantics: logical headings, landmarks, nav, lists, tables, buttons/links, status/alert roles.
- 3 pts — Keyboard: logical order, visible focus, no traps, overlays close with Escape and return focus.
- 2 pts — Controls have accessible names; form controls have visible labels.
- 2 pts — Text and meaningful graphics have sufficient contrast and remain legible at desktop sizes.
- 1.5 pts — Interactive targets are comfortably sized and separated for desktop pointer/keyboard use.
- 1.5 pts — Meaning is not carried by color alone; status, errors, progress, and disabled reasons are explicit.

### H. Enterprise polish and anti-slop craft — 12 points

- 3 pts — Uses real product evidence and task-specific composition rather than generic dashboard filler.
- 3 pts — Free of recognizable AI-generated design patterns and decorative noise.
- 2 pts — No fake social proof, fake metrics, fake customer logos, fake testimonials, or unsupported prestige cues.
- 2 pts — Visual restraint: every color, border, icon, badge, and emphasis has a job.
- 2 pts — Finish quality: no rough edges, accidental duplication, awkward truncation, inconsistent casing, or orphaned UI elements.

## 4. Individual pass/fail gates

- **Pass:** 95–100, no blockers, no unresolved major issues in the primary path.
- **Conditional pass:** 90–94, no blockers, only limited minor issues; must be rechecked after cleanup.
- **Needs work:** 75–89 or any major issue.
- **Fail:** below 75 or any blocker.

A screen is not “perfect” because a model gives it a high number. It passes only when the score, hard gates, evidence checks, and screen-specific requirements all pass.

## 5. Batch score — 100 points

The batch is evaluated as one product, not as isolated artboards.

### A. Shared shell and navigation consistency — 15 points

- Same 64px shell, container, spacing, wordmark, nav order, right-side Demo data/Help treatment.
- Correct active section and route mapping on every screen.
- Skip link and focus behavior consistent.

### B. End-to-end journey continuity — 18 points

- Capture ready → running → privacy review → save outcome → populated workflow reads as one continuous journey.
- Workflows → automation plan is a coherent drill-down.
- Stitching and Quality feel like supporting evidence for the same product, not separate apps.
- Breadcrumbs/back actions return to the logically correct place.

### C. Cross-screen copy and terminology consistency — 12 points

- Same names for the same objects and actions.
- No drift between “sample,” “activity,” “demo,” “workflow,” “grouping,” “check,” and “benchmark.”
- Repeated facts use one formulation.
- No contradictory labels or duplicate actions with different names.

### D. Cross-screen data and truth consistency — 15 points

- Same invoice/workflow entities, same sequence, same action counts, same benchmark values everywhere.
- Redaction examples match actual scrubber behavior or are explicitly labeled as simplified illustrations.
- Synthetic/demo labeling is consistent but not repetitive to the point of noise.
- No screen contradicts another screen's state or outcome.

### E. State coverage completeness — 15 points

Evaluate the state matrix below. Every required state must either exist or have an explicit reasoned waiver.

### F. Interaction and accessibility consistency — 10 points

- Same focus ring, keyboard behavior, disclosure behavior, dialog behavior, disabled reasons, alert/status patterns.
- Same control sizing and semantic patterns across screens.

### G. Visual system consistency — 10 points

- Same spacing scale, panel anatomy, typography, icon style, borders, color usage, emphasis levels.
- No screen looks like a separate template or generation batch.

### H. Batch-level enterprise/anti-slop coherence — 5 points

- The whole batch reads as one carefully designed operational product.
- No repeated stock layouts, generic cards, arbitrary badges, or “AI generated dashboard” sameness.

## 6. Batch pass/fail gates

The batch passes only when:

1. Batch score is **95+**.
2. No batch-level blocker exists.
3. Every required core journey screen individually passes.
4. Required state coverage is complete or consciously waived.
5. Cross-screen facts are consistent.
6. The primary user journey can be explained end-to-end without a glossary.
7. There is no unresolved contradiction between design target and actual product behavior.

## 7. Required desktop state coverage matrix

### Capture `/agent`

Required:

- ready/start state
- running state
- paused state, if pause exists
- privacy review before save
- saving/pending state, if save is not instant
- save success or direct transition into populated Workflows
- save uncertainty/failure
- import/file-empty or file-error state, if import is part of the primary offering

### Workflows `/rituals`

Required:

- loading state
- empty state
- populated workflow/process-map state
- automation-plan detail state
- load failure state, if the implementation can fail independently

### Stitching `/pipeline`

Required:

- unrun/empty state, if comparison is not automatic
- comparison result state
- loading/running state, if comparison is async
- failure state with stale-result handling
- comparison settings expanded state, if settings are offered
- SQL expanded state, if SQL is offered

### Quality `/evals`

Required:

- unrun state
- running state, if async
- passing saved benchmark state
- failing/regression state, if quality gates can fail
- load/run failure state
- technical metrics expanded state
- previous-runs/compare-runs state, if offered

### Global shell

Required:

- Help dialog open state with focus trap/Escape/focus return requirements
- keyboard focus visible state
- correct route mapping and active nav for every page
- privacy/data-mode explanation surfaced through Demo data or Help

Coverage can be waived only when the implementation cannot produce that state or the state would add unnecessary complexity. Waivers must be written down; silent omissions count against coverage.

## 8. Screen-specific acceptance criteria

### 8.1 Capture — ready/start

Must show:

- title `Capture a safe sample`
- concise subtitle explaining that invoice work becomes a workflow without sending sensitive text
- primary `Run 12-second demo`
- secondary `Import sample activity`
- compact journey progress: run demo → review privacy → view workflow
- synthetic/non-recording explanation
- invoice-work preview using product-truthful sequence and labels
- privacy panel explaining app/action names included, detected sensitive details replaced before saving, original text stays on device

Must not:

- say or imply the demo records the user's desktop
- show `Paused` before anything starts
- duplicate the journey or primary play action
- invent invoice queue examples or contacts
- imply a real save before review

### 8.2 Capture — running

Must show:

- same Capture shell and journey position
- obvious synthetic replay disclaimer
- accurate progress text and matching progress-bar ratio
- primary `Pause demo`; secondary `Stop demo`
- recent actions consistent with the actual replay script and elapsed time
- disabled `Review privacy` with the reason attached directly to the control

Must not:

- imply desktop recording
- show fabricated wall-clock times
- use progress numbers that disagree with the bar or action list

### 8.3 Capture — privacy review

Must show:

- title `Review what will be sent`
- exactly how many actions are represented out of the total
- paired original versus cleaned evidence
- original examples stay local; cleaned examples are what would be sent
- redaction examples consistent with the actual scrubber or explicitly marked simplified
- no plaintext invoice identifiers, emails, account numbers, payment identifiers, amounts, or other detected sensitive details in outbound examples
- primary save/view next step and secondary replay/back path

Must not:

- claim all sensitive data is always detected
- show only partial examples while implying they are the complete payload
- use realistic personal names, real domains, or real account identifiers
- alter action wording arbitrarily between original and cleaned versions

### 8.4 Capture — saving failed / uncertain

Must show:

- one honest heading such as `Could not confirm the save`
- connection interrupted before confirmation
- whether the reviewed sample remains locally available
- primary retry and secondary back/review path
- preserved review context and privacy evidence

Must not:

- claim nothing was sent unless the server confirmed rejection/no write
- claim rollback unless rollback actually happened
- duplicate alerts or invent timestamps/contacts
- lose the user's reviewed sample context

### 8.5 Workflows — populated

Must show:

- Workflows active
- selected `Invoice reconciliation`
- central evidence-based process map with readable main path, detour, and interruption
- amber detour for spreadsheet/currency work and Slack clearly outside the main path
- truthful observed session count, average duration, and explicitly estimated recoverable time with assumptions available
- one primary `Review automation plan`
- local/demo provenance concise and not overexplained

Must not:

- invent counts for unrelated workflows
- present estimates as guaranteed savings
- make the diagram too dense for an operator
- use amber decoratively rather than for detour/caution

### 8.6 Automation plan

Must show:

- breadcrumb `Workflows / Invoice reconciliation / Automation plan`
- proposal rows with plain approach and decision ownership
- explicit human ownership of payment approval
- guardrails and assumptions
- notice that RitualLens does not execute payments or change connected apps
- primary `Download draft plan`; secondary `Back to workflow`

Must not:

- include `Deploy automation`
- use all-caps alarm copy such as `NEVER`
- imply integrations or payment actions exist when they do not

### 8.7 Stitching — comparison

Must show:

- Stitching active
- title `Compare workflow grouping`
- dataset clearly labeled as synthetic/demo example data
- primary `Compare methods` where a run action is needed
- aligned comparison between time-only and context-aware grouping
- same invoice work visible in both lanes
- interruption visibly separated/excluded rather than silently disappearing
- collapsed comparison settings and SQL
- caveat that results use synthetic activity and are not production accuracy claims

Must not:

- use `naive` or `hybrid` in primary UI
- invent precision timestamps, gap durations, unrelated invoice numbers, or unrelated app sequences
- make the context-aware benefit hard to see

### 8.8 Quality — unrun

Must show:

- Quality active
- dataset selector and primary `Run quality check`
- honest `No check run for this selection`
- three pending criteria: zero private-detail leakage, context-aware grouping score threshold, improvement over time-only
- plain-language explanation that grouping score compares rebuilt workflows with known demo answers and is not task completion count
- technical metrics/previous/compare sections collapsed

Must not:

- show fake results before a run
- imply production certification
- overwhelm the first viewport with metric names

### 8.9 Quality — saved benchmark/passing

Must show:

- clearly labeled saved demo benchmark, not a fresh production certification
- run date/time with timezone
- exact product-truthful values when used: context-aware 93.3%, time-only 53.9%, improvement 39.5 percentage points, leakage 0%
- restrained comparison visualization
- pass rows connected to their criteria
- one primary action, normally `Run a new check`

Must not:

- open an unrelated blocking modal by default
- show multiple competing primary buttons
- call benchmark scores task completion or production accuracy

### 8.10 Workflows — empty

Must show:

- Workflows active
- `No workflows yet`
- exact reason/what happens next
- primary `Run invoice demo`
- secondary import path
- compact expected path

Must not:

- show fake charts, fake metrics, or placeholder workflow rows
- isolate the empty panel in a large unexplained dead area

### 8.11 Workflows — loading

Must show:

- Workflows active
- neutral `Loading saved workflows` status
- static skeleton matching the real list/map structure
- controls that cannot yet operate visibly disabled or absent

Must not:

- use shimmer/pulse decoration
- show fake data inside skeletons
- offer fake cancel/filter/export behavior

### 8.12 Stitching — comparison failed/stale

Must show:

- honest failure copy and what the user can do next
- primary retry
- previous result explicitly marked stale/not updated
- stale visualization subdued
- actual demo data context, not unrelated invented invoices/apps
- collapsed settings/SQL

Must not:

- expose stack traces
- claim rollback/no-write unless verified
- confuse stale results with fresh results

## 9. Desktop browser and DOM checks

At minimum, for every HTML prototype:

- no horizontal document overflow at 1440×900, 1280×800, or 1024×768
- no overlapping or clipped primary content
- correct active nav and real route hrefs
- skip-to-content link present and first in keyboard order
- all buttons/links have accessible names
- no placeholder `href="#"` on core navigation or primary path
- primary action in first viewport at 1440×900
- no browser console errors caused by missing elements or broken prototype scripts
- visible focus style
- disclosure controls keyboard-operable
- dialogs have correct dialog semantics, focus trap, Escape close, and focus return
- status/progress use appropriate roles and labels
- text contrast meets WCAG AA for normal text where measurable

Prototype deficiencies do not automatically prove the visual concept is wrong, but they block calling the prototype itself design-ready.

## 10. Production implementation gate, deferred

The design batch being approved does **not** mean the app is ready to deploy. After implementation, production readiness requires:

- `pnpm lint`
- `pnpm typecheck`
- `pnpm test`
- `pnpm build`
- `pnpm eval:ci`
- `pnpm smoke`
- production-build Playwright visual/interaction audit
- keyboard/dialog/focus verification
- privacy/scrubbing verification against real payloads
- no horizontal overflow or browser errors at desktop sizes
- live deployment inspection after explicit deployment approval

## 11. Review output format

Every screen review must report:

1. score out of 100
2. verdict: pass / conditional pass / needs work / fail
3. category subscores A–H
4. blockers, majors, minors, and notes with evidence
5. exact refinement instructions
6. whether the issue is visual, DOM, prototype behavior, product truth, or implementation scope
7. waived checks and reasons

Every batch review must report:

1. batch score out of 100
2. batch verdict
3. coverage matrix status
4. cross-screen contradictions
5. required new or replacement screens
6. exact batch-level refinement order
7. whether the batch is approved as an implementation target

No review may say “ready to deploy” unless the production implementation gate has also passed.
