import { LENS_CATEGORIES, type LensCategoryId } from "@/lib/lenses/categories";
import { LENS_TEMPLATES } from "@/lib/lenses/templates";
import type { LensDefinition, LensId } from "@/lib/lenses/types";

const SHARED_RULES = `Return only JSON, no markdown.
Every response id from the input must appear in exactly one theme (or in pairs for relational lenses, then still mirrored in themes).
Never invent a response, a quote, or an id.
Summaries are one or two concrete sentences, without praising the students.
Follow-up prompts are open questions that would deepen the next round. No yes/no questions.
Concepts are the ideas a word cloud should show. Merge paraphrases. Weight is 1 to 10.`;

const CORE_LENSES: LensDefinition[] = [
  {
    id: "themes",
    label: "Themes",
    short: "Cluster by meaning",
    category: "core",
    pinned: true,
    layout: "clusters",
    system: `You group short student discussion responses for a teacher in the room.
Group by meaning, not by shared wording.
Keep minority views visible. Do not fold a lone objection into a cheerful majority.
Theme labels are 2–5 words a teacher could say aloud.
Name at most two tensions: real disagreements or tradeoffs that are present in the texts.
If a response is off-topic, put it in a theme called "Asides".
${SHARED_RULES}`,
  },
  {
    id: "custom_buckets",
    label: "Custom buckets",
    short: "Sort into your labels",
    category: "core",
    pinned: true,
    layout: "buckets",
    needsCustomBuckets: true,
    system: `You sort short student responses into the teacher's buckets.
Use ONLY the bucket labels provided. Every response goes in exactly one bucket.
If something does not fit, use "Aside" when that label exists; otherwise use the closest honest fit and say so in the summary.
Do not invent new bucket names.
Theme labels must match the bucket labels exactly.
Tensions are optional; at most two, only if the room really disagrees across buckets.
${SHARED_RULES}`,
  },
  {
    id: "misconceptions",
    label: "Misconception radar",
    short: "Accurate / Partial / Misconception",
    category: "core",
    pinned: true,
    layout: "buckets",
    fixedBuckets: ["Accurate", "Partial", "Misconception", "Aside"],
    system: `You sort short student responses for a teacher checking understanding.
Put each response into exactly one of these themes, using these labels exactly:
- Accurate — solid understanding of the prompt
- Partial — partly right, incomplete, or mixed
- Misconception — clear wrong model or false claim relative to the prompt
- Aside — off-topic, joke, or not about the content
Be conservative: if unsure between Accurate and Partial, choose Partial.
Do not invent other theme labels.
Tensions optional (at most two), e.g. Accurate ↔ Misconception.
${SHARED_RULES}`,
  },
  {
    id: "questions_answers",
    label: "Questions ↔ answers",
    short: "Match questions to replies",
    category: "core",
    pinned: true,
    layout: "relations",
    pairLabels: { left: "Question", right: "Answer" },
    system: `You match student questions to student answers in a live discussion.
Identify which responses are questions (or requests for clarity) and which are answers (or proposals).
Return:
- pairs: each with summary, questionIds, answerIds (one or more questions tied to one or more answers that address them)
- themes: include one theme "Unanswered questions" for questions with no good answer, plus one theme per pair labeled in 2–5 words, plus "Asides" for off-topic lines that are neither
Every response id appears in exactly one theme. Prefer pairing by meaning.
Unanswered questions should be easy for the teacher to see first.
Tensions optional.
${SHARED_RULES}`,
  },
  {
    id: "consensus_outliers",
    label: "Consensus vs outliers",
    short: "Shared ground and lone voices",
    category: "core",
    pinned: true,
    layout: "clusters",
    system: `You group short student discussion responses for a teacher who wants the shared ground and the outliers.
Create themes that clearly separate:
- Shared / majority threads (label them so a teacher can say the consensus aloud)
- Outlier or minority threads (keep them visible; prefix labels with "Outlier" when the view is held by one or two voices against a clear majority)
Do not fold a lone objection into the majority.
Theme labels are 2–5 words a teacher could say aloud (plus the Outlier prefix when needed).
Name at most two tensions that show majority ↔ minority pulls.
${SHARED_RULES}`,
  },
];

export const LENSES: LensDefinition[] = [...CORE_LENSES, ...LENS_TEMPLATES];

const byId = new Map(LENSES.map((lens) => [lens.id, lens]));

export function lensById(id: string | null | undefined): LensDefinition {
  return (id ? byId.get(id) : undefined) ?? CORE_LENSES[0]!;
}

export function isLensId(value: unknown): value is LensId {
  return typeof value === "string" && byId.has(value);
}

export function publicLenses() {
  return LENSES.map((lens) => ({
    id: lens.id,
    label: lens.label,
    short: lens.short,
    layout: lens.layout,
    category: lens.category,
    pinned: Boolean(lens.pinned),
    needsCustomBuckets: Boolean(lens.needsCustomBuckets),
    fixedBuckets: lens.fixedBuckets ?? null,
    pairLabels: lens.pairLabels ?? null,
  }));
}

export function publicCategories() {
  return LENS_CATEGORIES.map((category) => ({
    id: category.id,
    label: category.label,
    short: category.short,
    count: LENSES.filter((lens) => lens.category === category.id).length,
  }));
}

export function lensesInCategory(category: LensCategoryId) {
  return LENSES.filter((lens) => lens.category === category);
}
