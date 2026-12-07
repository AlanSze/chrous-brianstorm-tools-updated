import type { AnalysisPair, LensId, LensLayout } from "@/lib/lenses/types";

export type RoundStatus = "open" | "locked";
export type RoundKind = "discussion" | "sort_race";
export type AnalysisSource = "llm" | "local";
export type { AnalysisPair, LensId, LensLayout };

export type SortLabelView = { id: string; name: string };
export type SortItemView = { id: string; text: string; correctLabelId?: string | null };
export type SortRacePublic = {
  labels: SortLabelView[];
  items: SortItemView[];
  startedAt: number | null;
  itemOrder: string[];
};
export type SortStandingView = {
  participantId: string;
  label: string;
  sharedName: boolean;
  correct: number | null;
  total: number;
  durationMs: number;
  finishedAt: number;
};
export type SortItemErrorView = {
  itemId: string;
  text: string;
  correctLabelId: string | null;
  correctLabel: string | null;
  answers: { labelId: string; label: string; count: number }[];
  wrongCount: number;
  total: number;
  wrongRate: number;
};
export type SortRaceHost = SortRacePublic & {
  results: {
    hasAnswerKey: boolean;
    finished: number;
    standing: SortStandingView[];
    commonErrors: SortItemErrorView[];
  };
};
export type SortRaceStudent = SortRacePublic & {
  submitted: boolean;
  myResult: {
    correct: number | null;
    total: number;
    durationMs: number;
  } | null;
};

export type Concept = {
  text: string;
  weight: number;
  themeId: string | null;
};

export type Theme = {
  id: string;
  label: string;
  summary: string;
  keywords: string[];
  responseIds: string[];
};

export type Tension = {
  id: string;
  label: string;
  summary: string;
  leftLabel: string;
  rightLabel: string;
  placements: { responseId: string; position: number }[];
};

export type Analysis = {
  id: string;
  roundId: string;
  createdAt: number;
  source: AnalysisSource;
  model: string | null;
  warning: string | null;
  lensId: LensId;
  layout: LensLayout;
  bucketLabels: string[] | null;
  overview: string;
  themes: Theme[];
  tensions: Tension[];
  followUps: string[];
  concepts: Concept[];
  pairs: AnalysisPair[];
  responseCount: number;
};

export type GroupDraft = Omit<
  Analysis,
  | "id"
  | "roundId"
  | "createdAt"
  | "source"
  | "model"
  | "warning"
  | "lensId"
  | "layout"
  | "bucketLabels"
  | "pairs"
> & {
  pairs?: AnalysisPair[];
};

export type RoundView = {
  id: string;
  index: number;
  prompt: string;
  status: RoundStatus;
  kind: RoundKind;
  createdAt: number;
  concepts: Concept[];
  freshCount: number;
  sortRace: SortRaceHost | null;
};

export type HostResponse = {
  id: string;
  roundId: string;
  text: string;
  hidden: boolean;
  createdAt: number;
  participant: { id: string; label: string; sharedName: boolean };
};

export type HostSnapshot = {
  room: {
    code: string;
    title: string;
    createdAt: number;
    isDemo: boolean;
    showCloudToStudents: boolean;
    maxPerPerson: number;
    askForNames: boolean;
  };
  rounds: RoundView[];
  activeRoundId: string;
  responses: HostResponse[];
  analyses: Analysis[];
  lenses: {
    id: LensId;
    label: string;
    short: string;
    layout: LensLayout;
    category: string;
    pinned: boolean;
    needsCustomBuckets: boolean;
    fixedBuckets: string[] | null;
    pairLabels: { left: string; right: string } | null;
  }[];
  lensCategories: { id: string; label: string; short: string; count: number }[];
  llm: { configured: boolean; model: string | null };
  replay: { running: boolean; cursor: number; total: number } | null;
};

export type StudentSnapshot = {
  room: {
    code: string;
    title: string;
    askForNames: boolean;
    maxPerPerson: number;
    showCloudToStudents: boolean;
  };
  round: {
    id: string;
    index: number;
    prompt: string;
    status: RoundStatus;
    kind: RoundKind;
  } | null;
  joined: boolean;
  me: { id: string; label: string; sharedName: boolean } | null;
  myResponses: {
    id: string;
    roundId: string;
    roundIndex: number;
    prompt: string;
    text: string;
  }[];
  responseCount: number;
  concepts: Concept[] | null;
  legend: { id: string; label: string }[] | null;
  sortRace: SortRaceStudent | null;
  /** True when the teacher desk may send response text to a configured model provider. */
  usesExternalModel: boolean;
};

export type CreateRoomInput = {
  title: string;
  prompt: string;
  showCloudToStudents: boolean;
  askForNames: boolean;
  maxPerPerson: number;
  kind?: RoundKind;
  sortRace?: {
    labels: string[];
    items: { text: string; correctLabel?: string | null }[];
  };
};

export type OpenSortRaceInput = {
  prompt: string;
  labels: string[];
  items: { text: string; correctLabel?: string | null }[];
};
