export type LensLayout = "clusters" | "buckets" | "relations";

export type LensId =
  | "themes"
  | "custom_buckets"
  | "misconceptions"
  | "questions_answers"
  | "consensus_outliers";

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
  /** Fixed column names; Custom buckets supplies these at runtime. */
  fixedBuckets?: string[];
  needsCustomBuckets?: boolean;
  system: string;
};
