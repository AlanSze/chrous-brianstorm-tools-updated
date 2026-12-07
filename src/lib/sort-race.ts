export type SortLabel = { id: string; name: string };

export type SortItem = {
  id: string;
  text: string;
  correctLabelId: string | null;
};

export type SortAssignment = { itemId: string; labelId: string };

export type SortRun = {
  id: string;
  roundId: string;
  participantId: string;
  startedAt: number;
  finishedAt: number;
  assignments: SortAssignment[];
};

export type SortRaceConfig = {
  labels: SortLabel[];
  items: SortItem[];
  /** When null, students wait for the teacher to start the race. */
  startedAt: number | null;
};

export type SortStanding = {
  participantId: string;
  label: string;
  sharedName: boolean;
  correct: number | null;
  total: number;
  durationMs: number;
  finishedAt: number;
};

export type SortItemError = {
  itemId: string;
  text: string;
  correctLabelId: string | null;
  correctLabel: string | null;
  answers: { labelId: string; label: string; count: number }[];
  wrongCount: number;
  total: number;
  wrongRate: number;
};

export type SortRaceResults = {
  hasAnswerKey: boolean;
  finished: number;
  standing: SortStanding[];
  commonErrors: SortItemError[];
};

export function parseLabelLines(raw: string): string[] {
  return raw
    .split(/\n|,/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .slice(0, 8);
}

export function parseItemLines(raw: string): string[] {
  return raw
    .split(/\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .slice(0, 40);
}

/** Accepts "item :: label" lines for an optional answer key. */
export function parseAnswerKey(raw: string, labels: string[]): Map<string, string> {
  const byName = new Map(labels.map((label) => [label.toLowerCase(), label]));
  const map = new Map<string, string>();
  for (const line of raw.split(/\n/)) {
    const clean = line.trim();
    if (!clean) continue;
    const parts = clean.split(/\s*::\s*|\s*=>\s*|\t/);
    if (parts.length < 2) continue;
    const item = parts[0]!.replace(/\s+/g, " ").trim();
    const label = parts.slice(1).join(" ").replace(/\s+/g, " ").trim();
    const matched = byName.get(label.toLowerCase());
    if (!item || !matched) continue;
    map.set(item.toLowerCase(), matched);
  }
  return map;
}

export function shuffleOrder(ids: string[], seed: string): string[] {
  const list = [...ids];
  let hash = 0;
  for (const char of seed) hash = (hash * 33 + char.charCodeAt(0)) >>> 0;
  for (let i = list.length - 1; i > 0; i -= 1) {
    hash = (hash * 1664525 + 1013904223) >>> 0;
    const j = hash % (i + 1);
    const a = list[i]!;
    list[i] = list[j]!;
    list[j] = a;
  }
  return list;
}

export function scoreRun(
  config: SortRaceConfig,
  run: SortRun,
): { correct: number | null; total: number } {
  const total = config.items.length;
  const hasKey = config.items.some((item) => item.correctLabelId);
  if (!hasKey) return { correct: null, total };
  const byItem = new Map(run.assignments.map((item) => [item.itemId, item.labelId]));
  let correct = 0;
  for (const item of config.items) {
    if (!item.correctLabelId) continue;
    if (byItem.get(item.id) === item.correctLabelId) correct += 1;
  }
  return { correct, total };
}

export function buildSortResults(
  config: SortRaceConfig,
  runs: SortRun[],
  participants: { id: string; label: string; sharedName: boolean }[],
): SortRaceResults {
  const labelName = new Map(config.labels.map((label) => [label.id, label.name]));
  const byParticipant = new Map(participants.map((item) => [item.id, item]));
  const hasAnswerKey = config.items.some((item) => item.correctLabelId);

  const standing = runs
    .map((run) => {
      const person = byParticipant.get(run.participantId);
      const scored = scoreRun(config, run);
      return {
        participantId: run.participantId,
        label: person?.label ?? "Left the room",
        sharedName: person?.sharedName ?? false,
        correct: scored.correct,
        total: scored.total,
        durationMs: Math.max(0, run.finishedAt - run.startedAt),
        finishedAt: run.finishedAt,
      };
    })
    .sort((a, b) => {
      if (hasAnswerKey) {
        const ac = a.correct ?? 0;
        const bc = b.correct ?? 0;
        if (bc !== ac) return bc - ac;
      }
      if (a.durationMs !== b.durationMs) return a.durationMs - b.durationMs;
      return a.finishedAt - b.finishedAt;
    });

  const commonErrors: SortItemError[] = config.items
    .map((item) => {
      const counts = new Map<string, number>();
      let total = 0;
      let wrongCount = 0;
      for (const run of runs) {
        const pick = run.assignments.find((entry) => entry.itemId === item.id)?.labelId;
        if (!pick) continue;
        total += 1;
        counts.set(pick, (counts.get(pick) ?? 0) + 1);
        if (item.correctLabelId && pick !== item.correctLabelId) wrongCount += 1;
      }
      const answers = [...counts.entries()]
        .map(([labelId, count]) => ({
          labelId,
          label: labelName.get(labelId) ?? labelId,
          count,
        }))
        .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
      const wrongRate = total === 0 ? 0 : item.correctLabelId ? wrongCount / total : 1 - (answers[0]?.count ?? 0) / total;
      return {
        itemId: item.id,
        text: item.text,
        correctLabelId: item.correctLabelId,
        correctLabel: item.correctLabelId ? (labelName.get(item.correctLabelId) ?? null) : null,
        answers,
        wrongCount: item.correctLabelId ? wrongCount : total - (answers[0]?.count ?? 0),
        total,
        wrongRate,
      };
    })
    .filter((item) => item.total > 0 && item.wrongRate >= 0.25)
    .sort((a, b) => b.wrongRate - a.wrongRate || b.wrongCount - a.wrongCount);

  return {
    hasAnswerKey,
    finished: runs.length,
    standing,
    commonErrors,
  };
}
