import type { LensCategoryId } from "@/lib/lenses/categories";

export type LensLayout = "clusters" | "buckets" | "relations";

/** Any registered lens or template id. */
export type LensId = string;

export type AnalysisPair = {
  id: string;
  summary: string;
  questionIds: string[];
  answerIds: string[];
};

export type LensDefinition = {
  id: LensId;
  label: string;
  short: string;
  layout: LensLayout;
  category: LensCategoryId;
  /** Shown as chips on the desk without opening the library. */
  pinned?: boolean;
  /** Fixed column names; Custom buckets supplies these at runtime. */
  fixedBuckets?: string[];
  needsCustomBuckets?: boolean;
  /** For relation boards: labels for the two sides. */
  pairLabels?: { left: string; right: string };
  system: string;
};
