import { groupLocally } from "@/lib/group";
import type { LensDefinition } from "@/lib/lenses/types";
import { tokenize } from "@/lib/text";
import type { Concept, GroupDraft, Theme } from "@/lib/types";

function clip(text: string, max: number) {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1).trimEnd()}…`;
}

function conceptsFromThemes(themes: Theme[]): Concept[] {
  return themes.flatMap((theme) =>
    theme.keywords.slice(0, 3).map((keyword, index) => ({
      text: keyword,
      weight: Math.max(3, 8 - index),
      themeId: theme.id,
    })),
  );
}

function ensureCoverage(
  themes: Theme[],
  items: { id: string; text: string }[],
  leftoverLabel = "Left aside",
): Theme[] {
  const seen = new Set(themes.flatMap((theme) => theme.responseIds));
  const missing = items.map((item) => item.id).filter((id) => !seen.has(id));
  if (missing.length === 0) return themes;
  return [
    ...themes,
    {
      id: `th_${themes.length}`,
      label: leftoverLabel,
      summary:
        missing.length === 1
          ? "One response did not land in the other columns, so it stays visible here."
          : `${missing.length} responses did not land in the other columns, so they stay visible here.`,
      keywords: [],
      responseIds: missing,
    },
  ];
}

function scoreLabel(text: string, label: string): number {
  const doc = tokenize(text);
  const labelTokens = tokenize(label);
  if (labelTokens.stems.length === 0) return 0;
  let hits = 0;
  for (const stem of labelTokens.stems) {
    if (doc.stems.includes(stem)) hits += 1;
  }
  const lower = text.toLowerCase();
  if (lower.includes(label.toLowerCase())) hits += 2;
  return hits / labelTokens.stems.length;
}

function assignBuckets(
  items: { id: string; text: string }[],
  labels: string[],
  fallbackLabel: string,
): Theme[] {
  const buckets = new Map<string, string[]>();
  for (const label of labels) buckets.set(label, []);
  if (!buckets.has(fallbackLabel)) buckets.set(fallbackLabel, []);

  for (const item of items) {
    let best = fallbackLabel;
    let bestScore = 0.15;
    for (const label of labels) {
      const score = scoreLabel(item.text, label);
      if (score > bestScore) {
        bestScore = score;
        best = label;
      }
    }
    buckets.get(best)!.push(item.id);
  }

  const themes: Theme[] = [];
  for (const label of [...labels, ...(buckets.has(fallbackLabel) && !labels.includes(fallbackLabel) ? [fallbackLabel] : [])]) {
    const responseIds = buckets.get(label) ?? [];
    if (responseIds.length === 0 && label === fallbackLabel && labels.includes(fallbackLabel)) {
      // keep empty fixed columns visible later via UI; skip empty fallback only if not fixed
    }
    themes.push({
      id: `th_${themes.length}`,
      label,
      summary:
        responseIds.length === 0
          ? "No responses landed here yet."
          : `${responseIds.length} ${responseIds.length === 1 ? "response" : "responses"} sorted here from shared wording on this machine.`,
      keywords: label.split(/\s+/).filter(Boolean).slice(0, 3),
      responseIds,
    });
  }
  return ensureCoverage(themes.filter((theme) => theme.responseIds.length > 0 || labels.includes(theme.label)), items, fallbackLabel);
}

function looksLikeQuestion(text: string): boolean {
  const clean = text.trim();
  if (clean.includes("?")) return true;
  return /^(why|how|what|when|where|who|which|can|could|should|would|is|are|do|does|did|will|may|might)\b/i.test(
    clean,
  );
}

function pairQuestionsAnswers(prompt: string, items: { id: string; text: string }[]): GroupDraft {
  const questions = items.filter((item) => looksLikeQuestion(item.text));
  const answers = items.filter((item) => !looksLikeQuestion(item.text));
  const usedAnswers = new Set<string>();
  const pairs: NonNullable<GroupDraft["pairs"]> = [];
  const themes: Theme[] = [];
  const unanswered: string[] = [];

  for (const question of questions) {
    let best: { id: string; score: number } | null = null;
    for (const answer of answers) {
      if (usedAnswers.has(answer.id)) continue;
      const score = scoreLabel(answer.text, question.text) + scoreLabel(question.text, answer.text);
      if (!best || score > best.score) best = { id: answer.id, score };
    }
    if (best && best.score >= 0.2) {
      usedAnswers.add(best.id);
      const pairId = `pair_${pairs.length}`;
      pairs.push({
        id: pairId,
        summary: clip(`Q: ${question.text}`, 220),
        questionIds: [question.id],
        answerIds: [best.id],
      });
      themes.push({
        id: `th_${themes.length}`,
        label: clip(question.text, 40),
        summary: "A question matched to a nearby answer from shared wording.",
        keywords: tokenize(question.text).surfaces.slice(0, 3),
        responseIds: [question.id, best.id],
      });
    } else {
      unanswered.push(question.id);
    }
  }

  if (unanswered.length > 0) {
    themes.unshift({
      id: `th_unanswered`,
      label: "Unanswered questions",
      summary: "These look like questions without a clear reply yet.",
      keywords: ["question"],
      responseIds: unanswered,
    });
  }

  const leftovers = answers.filter((item) => !usedAnswers.has(item.id)).map((item) => item.id);
  if (leftovers.length > 0) {
    themes.push({
      id: `th_${themes.length}`,
      label: "Open answers",
      summary: "Answers or comments not tied to a specific question.",
      keywords: ["answer"],
      responseIds: leftovers,
    });
  }

  const covered = ensureCoverage(themes, items, "Asides");
  return {
    overview: clip(
      `${questions.length} question-like lines, ${pairs.length} paired, ${unanswered.length} still open.`,
      400,
    ),
    themes: covered.map((theme, index) => ({ ...theme, id: `th_${index}` })),
    tensions: [],
    followUps: [
      unanswered[0]
        ? "Which unanswered question should the room take on next?"
        : "What still needs a clearer answer before we move on?",
    ],
    concepts: conceptsFromThemes(covered),
    responseCount: items.length,
    pairs,
  };
}

function consensusLocal(prompt: string, items: { id: string; text: string }[]): GroupDraft {
  const base = groupLocally(prompt, items);
  const sorted = [...base.themes].sort((a, b) => b.responseIds.length - a.responseIds.length);
  const majoritySize = sorted[0]?.responseIds.length ?? 0;
  const themes = sorted.map((theme, index) => {
    const isOutlier =
      theme.responseIds.length <= 2 &&
      majoritySize >= 3 &&
      theme.responseIds.length < majoritySize / 2 &&
      !/aside/i.test(theme.label);
    const label = isOutlier
      ? theme.label.toLowerCase().startsWith("outlier")
        ? theme.label
        : `Outlier · ${theme.label}`
      : theme.label;
    return { ...theme, id: `th_${index}`, label };
  });
  const outlierCount = themes.filter((theme) => /outlier/i.test(theme.label)).length;
  return {
    ...base,
    overview: clip(
      `${items.length} responses. Shared ground in the larger threads; ${outlierCount} outlier ${outlierCount === 1 ? "thread" : "threads"} kept visible.`,
      400,
    ),
    themes,
    concepts: conceptsFromThemes(themes),
    pairs: [],
  };
}

function misconceptionHints(text: string): "Accurate" | "Partial" | "Misconception" | "Aside" {
  const lower = text.toLowerCase();
  if (/\b(projector|office hours|wifi|lunch|bathroom)\b/.test(lower)) return "Aside";
  if (/\b(always|never|everyone|no one|prove|100%|completely wrong)\b/.test(lower)) {
    return "Misconception";
  }
  if (/\b(maybe|sometimes|not sure|kinda|kind of|partial|mixed|depends)\b/.test(lower)) {
    return "Partial";
  }
  if (/\b(should|check|source|evidence|draft|feedback|because)\b/.test(lower)) return "Accurate";
  return "Partial";
}

export function groupLocallyWithLens(
  lens: LensDefinition,
  prompt: string,
  items: { id: string; text: string }[],
  bucketLabels: string[] | null,
): GroupDraft {
  if (lens.layout === "relations") {
    const draft = pairQuestionsAnswers(prompt, items);
    const left = lens.pairLabels?.left ?? "Question";
    const right = lens.pairLabels?.right ?? "Answer";
    return {
      ...draft,
      overview: clip(
        `${lens.label}: matched ${left.toLowerCase()} ↔ ${right.toLowerCase()} from wording on this machine.`,
        400,
      ),
      followUps: draft.followUps.map((item) =>
        item.replace(/question/gi, left.toLowerCase()).replace(/answer/gi, right.toLowerCase()),
      ),
    };
  }
  if (lens.id === "consensus_outliers" || lens.id === "unpopular_opinion") {
    return consensusLocal(prompt, items);
  }
  if (lens.id === "misconceptions") {
    const labels = lens.fixedBuckets ?? ["Accurate", "Partial", "Misconception", "Aside"];
    const buckets = new Map(labels.map((label) => [label, [] as string[]]));
    for (const item of items) {
      const hint = misconceptionHints(item.text);
      const target = labels.includes(hint) ? hint : (labels[labels.length - 1] ?? hint);
      buckets.get(target)!.push(item.id);
    }
    const themes: Theme[] = labels.map((label, index) => ({
      id: `th_${index}`,
      label,
      summary:
        (buckets.get(label)?.length ?? 0) === 0
          ? "Empty from the wording pass on this machine."
          : `${buckets.get(label)!.length} placed here by a rough wording pass — re-group with a model for a careful reading.`,
      keywords: [label],
      responseIds: buckets.get(label) ?? [],
    }));
    return {
      overview: clip(
        `Misconception radar over ${items.length} responses (wording pass on this machine).`,
        400,
      ),
      themes,
      tensions: [],
      followUps: ["Which misconception should we unpack together before moving on?"],
      concepts: conceptsFromThemes(themes.filter((theme) => theme.responseIds.length > 0)),
      responseCount: items.length,
      pairs: [],
    };
  }
  if (lens.layout === "buckets") {
    const labels = (
      lens.fixedBuckets ??
      (bucketLabels ?? []).map((label) => label.trim()).filter(Boolean)
    ).slice(0, 5);
    if (labels.length >= 2) {
      const fallback = labels.find((label) => /aside|other|unsure|left/i.test(label)) ?? "Left aside";
      const themes = assignBuckets(items, labels, fallback);
      return {
        overview: clip(
          `${lens.label}: sorted into ${labels.join(", ")} from wording on this machine.`,
          400,
        ),
        themes,
        tensions: [],
        followUps: [`What would move more voices into “${labels[0]}”?`],
        concepts: conceptsFromThemes(themes),
        responseCount: items.length,
        pairs: [],
      };
    }
  }
  return { ...groupLocally(prompt, items), pairs: [] };
}
