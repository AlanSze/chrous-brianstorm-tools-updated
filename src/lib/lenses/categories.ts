export type LensCategoryId =
  | "core"
  | "synthesize"
  | "debate"
  | "exam"
  | "subject"
  | "gamified"
  | "pulse";

export type LensCategory = {
  id: LensCategoryId;
  label: string;
  short: string;
};

export const LENS_CATEGORIES: LensCategory[] = [
  { id: "core", label: "On the desk", short: "Everyday switches" },
  { id: "synthesize", label: "Synthesize & brainstorm", short: "Find patterns and ideas" },
  { id: "debate", label: "Debate & critical thinking", short: "Arguments and tensions" },
  { id: "exam", label: "Exam prep & assessment", short: "Mark schemes and traps" },
  { id: "subject", label: "Subject toolkits", short: "PEEL, CER, lab, sources" },
  { id: "gamified", label: "Gamified & creative", short: "Playful re-reads" },
  { id: "pulse", label: "Classroom pulse & SEL", short: "Confidence and climate" },
];
