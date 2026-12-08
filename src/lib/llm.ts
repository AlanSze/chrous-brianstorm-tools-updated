import { z } from "zod";
import { lensById, type LensDefinition } from "@/lib/lenses";
import type { AnalysisPair, Concept, GroupDraft, Theme, Tension } from "@/lib/types";

const ModelSchema = z.object({
  overview: z.string().optional(),
  themes: z
    .array(
      z.object({
        label: z.string(),
        summary: z.string().optional(),
        keywords: z.array(z.string()).optional(),
        responseIds: z.array(z.string()).optional(),
      }),
    )
    .optional(),
  tensions: z
    .array(
      z.object({
        label: z.string().optional(),
        summary: z.string().optional(),
        leftLabel: z.string().optional(),
        rightLabel: z.string().optional(),
        leftResponseIds: z.array(z.string()).optional(),
        rightResponseIds: z.array(z.string()).optional(),
      }),
    )
    .optional(),
  followUps: z.array(z.string()).optional(),
  concepts: z
    .array(
      z.object({
        text: z.string(),
        weight: z.coerce.number().optional(),
        themeLabel: z.string().optional(),
      }),
    )
    .optional(),
  pairs: z
    .array(
      z.object({
        summary: z.string().optional(),
        questionIds: z.array(z.string()).optional(),
        answerIds: z.array(z.string()).optional(),
      }),
    )
    .optional(),
});

export type LlmConfig = {
  /** True only when a key is set and external sends are explicitly allowed. */
  configured: boolean;
  hasApiKey: boolean;
  externalAllowed: boolean;
  model: string | null;
  modelName: string;
  baseUrl: string;
  apiKey: string;
};

function envFlag(name: string) {
  const value = (process.env[name] || "").trim().toLowerCase();
  return value === "1" || value === "true" || value === "yes" || value === "on";
}

export function llmConfig(): LlmConfig {
  const apiKey = (process.env.LLM_API_KEY || process.env.OPENAI_API_KEY || "").trim();
  const modelName = (process.env.LLM_MODEL || "gpt-4o-mini").trim();
  const baseUrl = (process.env.LLM_BASE_URL || "https://api.openai.com/v1").replace(
    /\/$/,
    "",
  );
  const hasApiKey = apiKey.length > 0;
  // Student responses leave the app only when the operator opts in.
  const externalAllowed = envFlag("CHORUS_ALLOW_EXTERNAL_LLM");
  const configured = hasApiKey && externalAllowed;
  return {
    configured,
    hasApiKey,
    externalAllowed,
    model: configured ? modelName : null,
    modelName,
    baseUrl,
    apiKey,
  };
}

function clip(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1).trimEnd()}…`;
}

function resolveBucketLabels(lens: LensDefinition, bucketLabels: string[] | null): string[] | null {
  if (lens.fixedBuckets) return [...lens.fixedBuckets];
  if (!lens.needsCustomBuckets) return null;
  return (bucketLabels ?? [])
    .map((label) => label.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .slice(0, 5);
}

export function normalizeModelResult(
  raw: unknown,
  items: { id: string; text: string }[],
  options?: { lens?: LensDefinition; bucketLabels?: string[] | null },
): GroupDraft {
  const parsed = ModelSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error("The model did not return the expected JSON.");
  }
  const data = parsed.data;
  const lens = options?.lens ?? lensById("themes");
  const buckets = resolveBucketLabels(lens, options?.bucketLabels ?? null);
  const known = new Set(items.map((item) => item.id));
  const seen = new Set<string>();
  const themes: Theme[] = [];

  const takeIds = (ids: string[] | undefined) => {
    const responseIds: string[] = [];
    for (const id of ids ?? []) {
      if (!known.has(id) || seen.has(id)) continue;
      seen.add(id);
      responseIds.push(id);
    }
    return responseIds;
  };

  if (buckets) {
    const byLabel = new Map<string, { summary?: string; keywords?: string[]; ids: string[] }>();
    for (const label of buckets) byLabel.set(label.toLowerCase(), { ids: [] });
    for (const theme of data.themes ?? []) {
      const label = clip(theme.label, 60);
      if (!label) continue;
      const bucket = byLabel.get(label.toLowerCase());
      if (!bucket) continue;
      bucket.summary = theme.summary;
      bucket.keywords = theme.keywords;
      for (const id of theme.responseIds ?? []) {
        if (!known.has(id) || seen.has(id)) continue;
        seen.add(id);
        bucket.ids.push(id);
      }
    }
    for (const label of buckets) {
      const bucket = byLabel.get(label.toLowerCase())!;
      themes.push({
        id: `th_${themes.length}`,
        label,
        summary: clip(
          bucket.summary ||
            (bucket.ids.length === 0
              ? "No responses in this bucket."
              : "Students raised this thread."),
          400,
        ),
        keywords: (bucket.keywords ?? [])
          .map((keyword) => clip(keyword, 32))
          .filter(Boolean)
          .slice(0, 5),
        responseIds: bucket.ids,
      });
    }
  } else {
    for (const theme of data.themes ?? []) {
      const label = clip(theme.label, 60);
      if (!label) continue;
      const responseIds = takeIds(theme.responseIds);
      if (responseIds.length === 0) continue;
      themes.push({
        id: `th_${themes.length}`,
        label,
        summary: clip(theme.summary || "Students raised this thread.", 400),
        keywords: (theme.keywords ?? [])
          .map((keyword) => clip(keyword, 32))
          .filter(Boolean)
          .slice(0, 5),
        responseIds,
      });
    }
  }

  const missing = items.map((item) => item.id).filter((id) => !seen.has(id));
  if (missing.length > 0) {
    const aside =
      themes.find((theme) => /^(aside|asides|left aside)$/i.test(theme.label)) ?? null;
    if (aside) {
      aside.responseIds.push(...missing);
      if (!aside.summary) {
        aside.summary = "Responses that did not land cleanly elsewhere stay visible here.";
      }
    } else {
      themes.push({
        id: `th_${themes.length}`,
        label: "Left aside",
        summary:
          missing.length === 1
            ? "One response did not land in the other threads, so it stays visible on its own."
            : `${missing.length} responses did not land in the other threads, so they stay visible here.`,
        keywords: [],
        responseIds: missing,
      });
    }
  }

  if (themes.length === 0) {
    throw new Error("The model returned no usable themes.");
  }

  const labelToId = new Map(themes.map((theme) => [theme.label.toLowerCase(), theme.id]));
  let concepts: Concept[] = (data.concepts ?? [])
    .map((concept) => {
      const text = clip(concept.text, 36);
      if (!text) return null;
      const themeId = concept.themeLabel
        ? (labelToId.get(concept.themeLabel.toLowerCase()) ?? null)
        : null;
      const weight = Math.max(1, Math.min(10, Math.round(concept.weight ?? 4)));
      return { text, weight, themeId };
    })
    .filter((concept): concept is Concept => concept !== null)
    .slice(0, 32);

  if (concepts.length === 0) {
    concepts = themes.flatMap((theme) =>
      theme.keywords.slice(0, 3).map((keyword, index) => ({
        text: keyword,
        weight: Math.max(3, 8 - index),
        themeId: theme.id,
      })),
    );
  }

  const tensions: Tension[] = (data.tensions ?? []).slice(0, 2).map((tension, index) => {
    const placements: Tension["placements"] = [];
    const place = (ids: string[] | undefined, position: number) => {
      for (const id of ids ?? []) {
        if (!known.has(id)) continue;
        const existing = placements.find((item) => item.responseId === id);
        if (existing) existing.position = 0.5;
        else placements.push({ responseId: id, position });
      }
    };
    place(tension.leftResponseIds, 0.12);
    place(tension.rightResponseIds, 0.88);
    return {
      id: `tn_${index}`,
      label: clip(tension.label || "A tension in the room", 80),
      summary: clip(tension.summary || "The responses pull in two directions.", 400),
      leftLabel: clip(tension.leftLabel || "One side", 40),
      rightLabel: clip(tension.rightLabel || "The other side", 40),
      placements,
    };
  });

  const followUps = (data.followUps ?? [])
    .map((prompt) => clip(prompt, 180))
    .filter((prompt) => prompt.length >= 8)
    .slice(0, 3);

  const largest = [...themes].sort((a, b) => b.responseIds.length - a.responseIds.length)[0];
  if (followUps.length === 0 && largest) {
    followUps.push(
      `If we took “${largest.label}” seriously, what would we do differently next time?`,
    );
  }

  const pairSeen = new Set<string>();
  const pairs: AnalysisPair[] = (data.pairs ?? [])
    .map((pair, index) => {
      const questionIds: string[] = [];
      const answerIds: string[] = [];
      for (const id of pair.questionIds ?? []) {
        if (!known.has(id) || pairSeen.has(id)) continue;
        pairSeen.add(id);
        questionIds.push(id);
      }
      for (const id of pair.answerIds ?? []) {
        if (!known.has(id) || pairSeen.has(id)) continue;
        pairSeen.add(id);
        answerIds.push(id);
      }
      if (questionIds.length === 0 && answerIds.length === 0) return null;
      return {
        id: `pair_${index}`,
        summary: clip(pair.summary || "A question matched with replies.", 400),
        questionIds,
        answerIds,
      };
    })
    .filter((pair): pair is AnalysisPair => pair !== null)
    .slice(0, 24);

  return {
    overview: clip(
      data.overview ||
        `${items.length} responses, gathered into ${themes.length} threads.`,
      400,
    ),
    themes,
    tensions,
    followUps,
    concepts,
    pairs,
    responseCount: items.length,
  };
}

function extractJson(text: string): unknown {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/);
  return JSON.parse(fenced ? fenced[1]! : trimmed);
}

function jsonShapeFor(lens: LensDefinition) {
  const base = {
    overview: "string",
    themes: [
      {
        label: "string",
        summary: "string",
        keywords: ["string"],
        responseIds: ["id"],
      },
    ],
    tensions: [
      {
        label: "string",
        summary: "string",
        leftLabel: "string",
        rightLabel: "string",
        leftResponseIds: ["id"],
        rightResponseIds: ["id"],
      },
    ],
    followUps: ["string"],
    concepts: [{ text: "string", weight: 1, themeLabel: "string" }],
  };
  if (lens.layout === "relations") {
    return {
      ...base,
      pairs: [
        {
          summary: "string",
          questionIds: ["id"],
          answerIds: ["id"],
        },
      ],
    };
  }
  return base;
}

export async function groupWithModel(
  prompt: string,
  items: { id: string; text: string }[],
  options?: { lens?: LensDefinition; bucketLabels?: string[] | null },
): Promise<{ draft: GroupDraft | null; model: string | null; warning: string | null }> {
  const config = llmConfig();
  if (!config.configured) {
    if (config.hasApiKey && !config.externalAllowed) {
      return {
        draft: null,
        model: null,
        warning:
          "An LLM key is set, but external model sends are off (CHORUS_ALLOW_EXTERNAL_LLM). Grouping used the wording on this machine.",
      };
    }
    return { draft: null, model: null, warning: null };
  }
  const { assertRateLimit, LIMITS } = await import("@/lib/limits");
  assertRateLimit("llm:global", LIMITS.llmCallsGlobalPerHour, 60 * 60 * 1000);
  const lens = options?.lens ?? lensById("themes");
  const buckets = resolveBucketLabels(lens, options?.bucketLabels ?? null);
  // Cap payload size so one analyze cannot ship the whole room to a paid provider.
  const outbound = items.slice(0, LIMITS.maxModelItems).map((item) => ({
    id: item.id,
    text: clip(item.text, 400),
  }));

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45_000);
  try {
    const response = await fetch(`${config.baseUrl}/chat/completions`, {
      method: "POST",
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: config.modelName,
        temperature: 0.2,
        messages: [
          { role: "system", content: lens.system },
          {
            role: "user",
            content: JSON.stringify({
              discussionPrompt: clip(prompt, 280),
              lens: lens.id,
              buckets,
              responses: outbound,
              jsonShape: jsonShapeFor(lens),
            }),
          },
        ],
      }),
    });
    if (!response.ok) {
      return {
        draft: null,
        model: null,
        warning: `The model returned ${response.status}, so this grouping used the wording on this machine.`,
      };
    }
    const body = (await response.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const content = body.choices?.[0]?.message?.content;
    if (!content) {
      return {
        draft: null,
        model: null,
        warning:
          "The model returned an empty reading, so this grouping used the wording on this machine.",
      };
    }
    const draft = normalizeModelResult(extractJson(content), items, {
      lens,
      bucketLabels: buckets,
    });
    return { draft, model: config.modelName, warning: null };
  } catch {
    return {
      draft: null,
      model: null,
      warning:
        "The model could not be reached, so this grouping used the wording on this machine.",
    };
  } finally {
    clearTimeout(timer);
  }
}
