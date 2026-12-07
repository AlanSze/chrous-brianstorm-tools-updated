import type { LensDefinition } from "@/lib/lenses/types";

const RULES = `Return only JSON, no markdown.
Every response id from the input must appear in exactly one theme (and in pairs when this lens uses pairs).
Never invent a response, a quote, or an id.
Summaries are one or two concrete sentences, without praising the students.
Follow-up prompts are open questions that deepen the next round. No yes/no questions.
Concepts are cloud ideas. Merge paraphrases. Weight is 1 to 10.`;

function buckets(
  id: string,
  label: string,
  short: string,
  category: LensDefinition["category"],
  names: string[],
  guide: string,
): LensDefinition {
  return {
    id,
    label,
    short,
    category,
    pinned: false,
    layout: "buckets",
    fixedBuckets: names,
    system: `${guide}
Use ONLY these bucket labels exactly: ${names.join(", ")}.
Every response goes in exactly one bucket. Prefer Aside for off-topic lines when that label exists.
Do not invent new bucket names. Theme labels must match the bucket labels exactly.
Tensions optional; at most two.
${RULES}`,
  };
}

function clusters(
  id: string,
  label: string,
  short: string,
  category: LensDefinition["category"],
  guide: string,
): LensDefinition {
  return {
    id,
    label,
    short,
    category,
    pinned: false,
    layout: "clusters",
    system: `${guide}
Theme labels are 2–5 words a teacher could say aloud.
Keep minority views visible. Do not fold a lone objection into a cheerful majority.
Name at most two tensions when a real disagreement is present.
If a response is off-topic, put it in a theme called "Asides".
${RULES}`,
  };
}

function relations(
  id: string,
  label: string,
  short: string,
  category: LensDefinition["category"],
  left: string,
  right: string,
  guide: string,
): LensDefinition {
  return {
    id,
    label,
    short,
    category,
    pinned: false,
    layout: "relations",
    pairLabels: { left, right },
    system: `${guide}
Identify ${left.toLowerCase()} vs ${right.toLowerCase()}.
Return pairs (summary, questionIds for the “${left}” side, answerIds for the “${right}” side) plus themes:
- one theme "Unmatched ${left}" for ${left.toLowerCase()} without a clear match
- one theme per pair (2–5 word label)
- "Asides" for off-topic lines
Every response id appears in exactly one theme.
${RULES}`,
  };
}

/** Preset catalog from the brainstorm, folded onto the four layouts. */
export const LENS_TEMPLATES: LensDefinition[] = [
  // Synthesize & brainstorm
  clusters(
    "idea_fusion",
    "Idea fusion",
    "Merge overlapping suggestions",
    "synthesize",
    "You cluster student ideas by meaning and name the hybrids a teacher could combine aloud.",
  ),
  buckets(
    "feasible_moonshot",
    "Feasible vs moonshot",
    "Grounded ideas vs stretch",
    "synthesize",
    ["Feasible now", "Needs support", "Moonshot", "Aside"],
    "Sort ideas by how realistic they are for this class right now.",
  ),
  buckets(
    "swot",
    "SWOT",
    "Strengths, weaknesses, opportunities, threats",
    "synthesize",
    ["Strengths", "Weaknesses", "Opportunities", "Threats", "Aside"],
    "Sort each response into a SWOT cell for the discussion prompt.",
  ),
  buckets(
    "impact_effort",
    "Impact × effort",
    "High/low impact and effort",
    "synthesize",
    ["Quick wins", "Big bets", "Fill-ins", "Money pits", "Aside"],
    "Sort proposals by likely impact and effort for this room.",
  ),
  clusters(
    "missing_piece",
    "Missing piece",
    "What the room has not said yet",
    "synthesize",
    "Cluster what students said, then name gaps: themes should highlight absences and under-said angles as clearly as the present threads.",
  ),
  clusters(
    "opposite_day",
    "Opposite day",
    "Invert the room’s instincts",
    "synthesize",
    "Group responses, then surface the reverse of the dominant advice as visible minority or ‘invert this’ themes.",
  ),
  clusters(
    "metaphor_museum",
    "Metaphor museum",
    "Cluster by shared metaphors",
    "synthesize",
    "Group by the metaphors and analogies students use, not by policy positions.",
  ),
  buckets(
    "parking_lot",
    "Parking lot",
    "On-topic vs park for later",
    "synthesize",
    ["On topic", "Worth parking", "Off topic", "Aside"],
    "Separate live discussion from items to park without losing them.",
  ),

  // Debate & critical thinking
  relations(
    "argument_counter",
    "Argument ↔ counter",
    "Match claims to rebuttals",
    "debate",
    "Argument",
    "Counter",
    "Match claims to counters in a live debate.",
  ),
  buckets(
    "pro_con",
    "Pro vs con",
    "For, against, mixed",
    "debate",
    ["Pro", "Con", "Mixed / conditional", "Aside"],
    "Sort each response by stance on the prompt.",
  ),
  buckets(
    "fact_opinion",
    "Fact vs opinion",
    "Evidence, judgment, hype",
    "debate",
    ["Fact / evidence", "Opinion", "Hype / clickbait", "Aside"],
    "Sort claims by how grounded they are.",
  ),
  buckets(
    "nuance_scale",
    "Nuance scale",
    "1–5 agreement spectrum as columns",
    "debate",
    ["1 Strongly no", "2 Lean no", "3 Mixed", "4 Lean yes", "5 Strongly yes"],
    "Place each response on a 1–5 nuance spectrum about the prompt.",
  ),
  buckets(
    "fallacy_spot",
    "Fallacy spotter",
    "Reasoning quality",
    "debate",
    ["Sound reasoning", "Thin evidence", "Likely fallacy", "Aside"],
    "Sort by quality of reasoning relative to the prompt—not by whether you agree.",
  ),
  clusters(
    "stakeholder_views",
    "Stakeholder views",
    "Who is speaking from which seat",
    "debate",
    "Cluster by the stakeholder or role each response implies (student, teacher, family, institution, public).",
  ),
  buckets(
    "devil_advocate",
    "Devil’s advocate",
    "Support, challenge, complicate",
    "debate",
    ["Supports the claim", "Challenges the claim", "Complicates it", "Aside"],
    "Sort how each voice relates to the main claim in the prompt.",
  ),
  relations(
    "problem_solution",
    "Problem ↔ solution",
    "Match problems to proposals",
    "debate",
    "Problem",
    "Solution",
    "Match stated problems to proposed solutions.",
  ),

  // Exam prep & assessment
  buckets(
    "mark_scheme",
    "Mark scheme",
    "Level bands from a rubric",
    "exam",
    ["Level 4", "Level 3", "Level 2", "Level 1", "Aside"],
    "Sort responses into rough mark-scheme bands for the prompt. Be conservative.",
  ),
  buckets(
    "command_words",
    "Command words",
    "Describe, explain, evaluate…",
    "exam",
    ["Describe / identify", "Explain / analyse", "Evaluate / justify", "Off-command", "Aside"],
    "Sort by which exam command word the response actually does.",
  ),
  buckets(
    "trap_radar",
    "Trap & trick radar",
    "Solid, partial, trapped",
    "exam",
    ["Solid answer", "Partial", "Fell for a trap", "Aside"],
    "Find answers that fell into common exam traps for this prompt.",
  ),
  buckets(
    "spot_mistake",
    "Spot the mistake",
    "Correct, flawed, unsure",
    "exam",
    ["Correct", "Has a mistake", "Unsure / incomplete", "Aside"],
    "Sort whether the response is correct relative to the prompt.",
  ),
  clusters(
    "exam_questions",
    "Exam question forge",
    "Turn ideas into exam-style asks",
    "exam",
    "Cluster student lines into groups a teacher could turn into exam questions; labels should sound like question stems.",
  ),
  buckets(
    "exit_ticket",
    "Exit ticket tiers",
    "Got it / almost / not yet",
    "exam",
    ["Got it", "Almost", "Not yet", "Aside"],
    "Sort exit-ticket style understanding of the prompt.",
  ),
  buckets(
    "mnemonic_ready",
    "Cheat-sheet ready",
    "Keep, compress, drop",
    "exam",
    ["Keep on the sheet", "Compress first", "Drop", "Aside"],
    "Sort what belongs on a one-minute pre-exam sheet.",
  ),

  // Subject toolkits
  buckets(
    "peel",
    "PEEL",
    "Point, evidence, explain, link",
    "subject",
    ["Point", "Evidence", "Explain", "Link", "Aside"],
    "Sort each response into the PEEL move it mostly performs.",
  ),
  buckets(
    "cer",
    "CER",
    "Claim, evidence, reasoning",
    "subject",
    ["Claim", "Evidence", "Reasoning", "Aside"],
    "Sort science/argument writing into Claim–Evidence–Reasoning.",
  ),
  buckets(
    "lab_hoc",
    "Lab: H/O/C",
    "Hypothesis, observation, conclusion",
    "subject",
    ["Hypothesis", "Observation", "Conclusion", "Aside"],
    "Sort lab-talk into hypothesis, observation, or conclusion.",
  ),
  buckets(
    "lab_errors",
    "Lab error clinic",
    "Method, measurement, analysis",
    "subject",
    ["Method issue", "Measurement issue", "Analysis issue", "No clear error", "Aside"],
    "Diagnose where experimental thinking went wrong.",
  ),
  buckets(
    "variables",
    "Variable ID",
    "Independent, dependent, control",
    "subject",
    ["Independent", "Dependent", "Control", "Confused", "Aside"],
    "Sort which variable type the student is talking about.",
  ),
  buckets(
    "source_reliability",
    "Source reliability",
    "Reliable, shaky, unreliable",
    "subject",
    ["Reliable", "Shaky", "Unreliable", "Aside"],
    "Sort judgments about sources in the discussion.",
  ),
  buckets(
    "literary_devices",
    "Literary devices",
    "Device vs plot talk",
    "subject",
    ["Names a device", "Close reading", "Plot only", "Aside"],
    "Sort literary discussion by whether a device is named or only plot is retold.",
  ),
  buckets(
    "timeline",
    "Chronology",
    "Before, during, after",
    "subject",
    ["Before", "During", "After", "Out of time", "Aside"],
    "Sort responses by when they sit in a process or narrative.",
  ),
  buckets(
    "code_bugs",
    "Code bug clinic",
    "Syntax, logic, unclear",
    "subject",
    ["Syntax / typo", "Logic bug", "Unclear intent", "Works", "Aside"],
    "Sort coding comments by bug type.",
  ),
  buckets(
    "bilingual_bridge",
    "Bilingual bridge",
    "Same idea across languages",
    "subject",
    ["Shared concept", "Translation gap", "Register / tone", "Aside"],
    "Group ideas that mean the same across languages or registers; flag gaps.",
  ),
  buckets(
    "tone_register",
    "Tone & register",
    "Formal, informal, off",
    "subject",
    ["Formal", "Informal", "Mismatched tone", "Aside"],
    "Sort by register relative to the prompt’s audience.",
  ),

  // Gamified & creative
  clusters(
    "vibe_clusters",
    "Vibe clusters",
    "Mood and energy of the room",
    "gamified",
    "Cluster by mood, energy, and vibe words students use—not by policy content alone.",
  ),
  buckets(
    "tier_list",
    "Tier list",
    "S / A / B / C ranks",
    "gamified",
    ["S", "A", "B", "C", "Aside"],
    "Rank what students propose into a playful tier list for the prompt.",
  ),
  buckets(
    "two_truths",
    "2 truths & a lie",
    "Likely true vs likely false",
    "gamified",
    ["Likely true", "Contested", "Likely false", "Aside"],
    "Sort claims by how true they seem relative to the prompt.",
  ),
  clusters(
    "guess_concept",
    "Guess the concept",
    "Cluster clues toward a term",
    "gamified",
    "Cluster student clues as if the room is guessing a hidden concept; theme labels should name candidate concepts.",
  ),
  buckets(
    "teach_10",
    "Teach a 10-year-old",
    "Clear, jargon, confusing",
    "gamified",
    ["Crystal clear", "Needs simpler words", "Confusing", "Aside"],
    "Sort how explainable each response would be to a younger learner.",
  ),
  clusters(
    "headline_vs_reality",
    "Headline vs reality",
    "Hype clusters vs careful claims",
    "gamified",
    "Separate flashy one-liners from careful, hedged, or evidence-heavy claims.",
  ),
  buckets(
    "shark_tank",
    "Shark Tank",
    "Pitch strength",
    "gamified",
    ["Invest", "Maybe", "Pass", "Aside"],
    "Sort pitches by how investable they sound for the prompt.",
  ),

  // Classroom pulse & SEL
  buckets(
    "confidence",
    "Confidence check",
    "Sure, shaky, lost",
    "pulse",
    ["Confident", "Shaky", "Lost", "Aside"],
    "Sort how confident each voice sounds about the prompt.",
  ),
  buckets(
    "sentiment_weather",
    "Room weather",
    "Mood of the class",
    "pulse",
    ["Clear skies", "Cloudy", "Stormy", "Aside"],
    "Sort the emotional weather of each response.",
  ),
  buckets(
    "too_shy",
    "Too shy to ask",
    "Questions, worries, ideas",
    "pulse",
    ["Question", "Worry", "Idea", "Aside"],
    "Sort anonymous-feeling lines into questions, worries, or ideas.",
  ),
  buckets(
    "feedback_sandwich",
    "Feedback sandwich",
    "Warmth, growth, close",
    "pulse",
    ["Warm start", "Growth note", "Encouraging close", "Aside"],
    "Sort peer-feedback moves into sandwich parts.",
  ),
  buckets(
    "blockers_actions",
    "Blockers vs actions",
    "Stuck vs next step",
    "pulse",
    ["Blocker", "Next action", "Both", "Aside"],
    "Sort whether the student names a blocker, an action, or both.",
  ),
  clusters(
    "unpopular_opinion",
    "Unpopular opinions",
    "Consensus vs brave dissent",
    "pulse",
    "Highlight shared class consensus and clearly mark unpopular or brave dissenting threads.",
  ),
  buckets(
    "pace_check",
    "Pace check",
    "Too fast, OK, too slow",
    "pulse",
    ["Too fast", "About right", "Too slow", "Aside"],
    "Sort comments about the pace of the lesson or discussion.",
  ),
];
