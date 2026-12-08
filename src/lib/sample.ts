import rawLines from "@/lib/sample-data.json";

export const SAMPLE_TITLE = "How we use AI here";

export const SAMPLE_PROMPT =
  "What should we change about how we use AI tools in this class?";

export type SampleFacet =
  | "feedback"
  | "literacy"
  | "access"
  | "voice"
  | "brainstorm"
  | "dependency"
  | "aside";

export type SampleLine = {
  who: string;
  name: string | null;
  text: string;
  /** Ground truth for tests. The grouper must not read this field. */
  facet: SampleFacet;
};

export const SAMPLE_LINES: SampleLine[] = rawLines as SampleLine[];
