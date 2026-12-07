# Integrating the lens library into Chorus

This turns the long brainstorm of 80+ AI grouping modes into a product plan that fits the existing app in [AlanSze/chrous-brianstorm-tools](https://github.com/AlanSze/chrous-brianstorm-tools).

**Do not build 80 features.** Build one lens engine, four layouts, and a template library. Almost every mode in the brainstorm is a prompt + labels on top of those four layouts.

## Verdict

Chorus already has:

- Live room join (code + QR), optional names, hide/restore, rounds
- Teacher desk + Present projector
- One strong lens: **Themes** (clusters), **Tensions** (spectrum), **Cloud** (concepts)
- LLM grouping with JSON repair and local fallback

What is missing is **Dynamic Lens Switching**: re-sort the same responses under a different rule without changing the room.

## Architecture (map the brainstorm onto Chorus)

### Layer 1 — Live canvas (keep)

Already shipped: frictionless join, universal text box, optional anonymity, teacher moderation, present mode.

Parking Lot from the brainstorm maps to:

- Teacher **Hide** today
- An auto **Aside / Parking Lot** bucket later (LLM or heuristic), still teacher-overridable

Do **not** blur the whole board until a student posts in the first cut. Chorus already lets the teacher keep the student cloud off; that is the safer version of “post first, see later.”

### Layer 2 — Four layouts (build these once)

| Layout | Chorus today | Build | Absorbs |
| --- | --- | --- | --- |
| Clusters | `ThemeBoard` + `WordCloud` | Keep | Theme synthesis, consensus/outliers, vibe clusters, metaphors, missing piece, mind-map style summaries |
| Buckets | — | Add `ColumnBoard` | Custom rubric, CER, SWOT, PEEL, misconceptions, mark scheme, parking lot, exam packs |
| Spectrum / matrix | `TensionBoard` (1D) | Extend + add `MatrixBoard` | Nuance 1–5, confidence, impact×effort, micro/macro |
| Relations | — | Add `PairBoard` | Questions↔answers, problem↔solution, dependency chains, yes-and threading |

### Layer 3 — Lens switcher (the killer feature)

Today `POST /api/rooms/:code/analyze` always runs the Themes prompt.

Change to:

1. A **lens registry** (`src/lib/lenses/*.ts`) with `{ id, label, layout, buckets?, system, schema }`
2. `analyzeRound(code, hostKey, roundId, lensId)`
3. Store **one Analysis per (roundId, lensId)** so switching lenses is instant if already computed
4. Desk / Present UI: `[Lens: Themes ▾]` next to **Group the room**

## Sort Race (shipped as a round kind)

Separate from AI lenses, but it belongs in the same product:

- Teacher **imports pre-set cards** and **provides labels**
- Optional answer key (`card :: label`)
- Students **race** to classify every card
- Desk shows **standings** (accuracy, then time) and **common errors**
- Present shows common errors **without names**

Create from the home page (**Sort race**) or from the desk (**Start a sort race**). API: `POST /api/rooms/:code/sort-race` with `open` / `start` / `submit`.

## MVP lenses (integrate next)

1. **Themes** — already default
2. **Custom buckets** — teacher types 2–5 labels; covers most subject needs without hardcoding
3. **Misconception radar** — Accurate / Partial / Misconception / Aside
4. **Questions vs answers** — relational layout; unanswered questions on top
5. **Consensus vs outliers** — Themes prompt variant; minority views already protected

Secondary pack after that: Mark scheme decoder, PEEL, confidence spectrum, impact×effort, bilingual bridge (LLM-only).

## Code touch points

| Change | Files |
| --- | --- |
| Lens definitions | new `src/lib/lenses/` |
| Analysis keyed by lens | `src/lib/types.ts`, `src/lib/store.ts` |
| Prompt + schema per lens | `src/lib/llm.ts` |
| Column / matrix / pair UI | new boards under `src/components/` |
| Switcher on desk + present | `src/components/desk.tsx` |
| Tests per lens | `tests/chorus.test.ts` + fixture responses |

Preserve invariants from the README:

- Names never on the projector
- Every response id appears in exactly one group (or Left aside)
- Model failure falls back or warns; never invent ids
- One Node process + `data/chorus.json` unless storage is redesigned later

## What not to integrate in the first cut

These fight Chorus’s current product promises:

- Private peer mini-threads / complementary-perspective DMs
- Automatic team formation from names
- Boss Battle / AI counter-argument games as core flows
- Silent rubric grading that scores students by default

They can live later as opt-in packs. Custom buckets already lets a teacher approximate many of them without new privacy surface.

## Suggested desk chrome

```
[Chorus]  DEMO  Invite  Present
Prompt…
[Group again] [Lens: Themes ▾] [Close round] [Students see cloud]

Cloud | Themes/Buckets | Spectrum | Relations
…boards…
Voices (names on desk only)
```

`More…` opens a searchable lens library (Synthesize, Debate, Exam, Subject, Gamified, Pulse) plus **Custom**.

## Roadmap

1. **Lens engine** — registry, cache by lens, Custom buckets, Misconceptions, ColumnBoard
2. **Secondary pack** — Q↔A, Consensus/Outliers, Confidence spectrum, PEEL / mark-scheme templates
3. **Depth** — Impact×Effort matrix, Parking Lot auto-bucket, smart lens suggestion from the prompt, export
4. **Later** — private matching, teams, gamified Boss Battle, opt-in assessment scoring

## Bottom line for the colleague

The brainstorm is a **catalog of lenses**, not a backlog of screens. Keep Chorus’s room. Add layouts and a switcher. Ship Custom + Misconceptions next; most of the 80 ideas then become prompt templates in the library.
