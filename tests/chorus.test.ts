import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEMO_CODE } from "@/lib/demo";
import { ChorusError } from "@/lib/errors";
import { groupLocally } from "@/lib/group";
import { normalizeModelResult } from "@/lib/llm";
import { discussionMarkdown } from "@/lib/markdown";
import { SAMPLE_LINES, SAMPLE_PROMPT, type SampleFacet } from "@/lib/sample";
import {
  analyzeRound,
  createRoom,
  deleteRoom,
  hostView,
  joinRoom,
  openRound,
  openSample,
  openSortRace,
  pumpReplay,
  resetStoreForTests,
  restoreDemo,
  setCloudVisibility,
  setLatestLocked,
  setResponseHidden,
  startReplay,
  startSortRace,
  studentView,
  submitResponse,
  submitSortRace,
} from "@/lib/store";
import { detailForConcept } from "@/lib/concept-detail";
import { groupLocallyWithLens, LENSES, lensById, publicCategories } from "@/lib/lenses";
import { buildSortResults, parseAnswerKey, parseItemLines, parseLabelLines } from "@/lib/sort-race";
import { layoutCloud } from "@/lib/wordcloud";

beforeEach(async () => {
  delete process.env.LLM_API_KEY;
  delete process.env.OPENAI_API_KEY;
  await resetStoreForTests();
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await resetStoreForTests();
});

function facetMajority(facet: SampleFacet) {
  const rows = SAMPLE_LINES.map((line, index) => ({ ...line, id: `s${index}` }));
  const grouped = groupLocally(
    SAMPLE_PROMPT,
    rows.map((row) => ({ id: row.id, text: row.text })),
  );
  const themeOf = new Map<string, string>();
  for (const theme of grouped.themes) {
    for (const id of theme.responseIds) themeOf.set(id, theme.id);
  }
  const ids = rows.filter((row) => row.facet === facet).map((row) => row.id);
  const counts = new Map<string, number>();
  for (const id of ids) {
    const theme = themeOf.get(id) ?? "missing";
    counts.set(theme, (counts.get(theme) ?? 0) + 1);
  }
  const best = Math.max(...counts.values());
  return {
    grouped,
    share: best / ids.length,
    themeOf,
    rows,
  };
}

describe("local grouping of the sample discussion", () => {
  it("covers every response once and keeps the main threads together", async () => {
    const feedback = facetMajority("feedback");
    const { grouped } = feedback;
    const ids = grouped.themes.flatMap((theme) => theme.responseIds);
    expect(new Set(ids).size).toBe(SAMPLE_LINES.length);
    expect(ids).toHaveLength(SAMPLE_LINES.length);
    expect(grouped.themes.length).toBeGreaterThanOrEqual(4);
    expect(grouped.themes.length).toBeLessThanOrEqual(8);
    expect(grouped.concepts.length).toBeGreaterThanOrEqual(8);
    expect(grouped.followUps.length).toBeGreaterThanOrEqual(2);
    expect(grouped.tensions.length).toBeGreaterThanOrEqual(1);

    for (const facet of [
      "feedback",
      "literacy",
      "access",
      "voice",
      "brainstorm",
      "dependency",
    ] as const) {
      const result = facet === "feedback" ? feedback : facetMajority(facet);
      expect(result.share, facet).toBeGreaterThanOrEqual(0.6);
    }

    const rowsById = new Map(feedback.rows.map((row) => [row.id, row.facet]));
    const asides = feedback.rows.filter((row) => row.facet === "aside");
    for (const aside of asides) {
      const themeId = feedback.themeOf.get(aside.id);
      const theme = grouped.themes.find((item) => item.id === themeId);
      const others = theme?.responseIds.filter((id) => rowsById.get(id) !== "aside") ?? [];
      expect(others, aside.text).toHaveLength(0);
    }
  });

  it("is deterministic", async () => {
    const items = SAMPLE_LINES.map((line, index) => ({ id: `s${index}`, text: line.text }));
    expect(groupLocally(SAMPLE_PROMPT, items)).toEqual(groupLocally(SAMPLE_PROMPT, [...items].reverse()));
  });
});

describe("model output repair", () => {
  it("drops unknown ids and keeps missed responses visible", async () => {
    const draft = normalizeModelResult(
      {
        overview: "Two threads, and one left out.",
        themes: [
          {
            label: "Drafts",
            summary: "People want feedback on drafts.",
            keywords: ["draft"],
            responseIds: ["a", "missing", "a"],
          },
        ],
        followUps: ["What would the next assignment change?"],
        concepts: [{ text: "Draft", weight: "8", themeLabel: "Drafts" }],
      },
      [
        { id: "a", text: "Feedback on a draft." },
        { id: "b", text: "I need office hours." },
      ],
    );
    const ids = draft.themes.flatMap((theme) => theme.responseIds);
    expect(ids).toEqual(["a", "b"]);
    expect(draft.themes[1]?.label).toBe("Left aside");
    expect(draft.concepts[0]).toMatchObject({ text: "Draft", weight: 8, themeId: "th_0" });
  });
});

describe("word cloud layout", () => {
  it("keeps words inside the frame without stacking them", async () => {
    const words = [
      "Draft",
      "Feedback",
      "Voice",
      "Paid tools",
      "Sources",
      "Brainstorm",
      "Habit",
      "Office hours",
      "Rewrite",
      "Access",
      "Outline",
      "Energy",
    ].map((text, index) => ({ text, weight: 12 - index, themeId: index % 2 === 0 ? "th_0" : "th_1" }));
    const placed = layoutCloud(words, 800, 500, (text, fontSize) => ({
      w: text.length * fontSize * 0.48,
      h: fontSize * 1.15,
    }));
    expect(placed.length).toBeGreaterThanOrEqual(10);
    for (const word of placed) {
      expect(word.x).toBeGreaterThanOrEqual(6);
      expect(word.y).toBeGreaterThanOrEqual(6);
      expect(word.x + word.w).toBeLessThanOrEqual(794);
      expect(word.y + word.h).toBeLessThanOrEqual(494);
    }
    for (let i = 0; i < placed.length; i += 1) {
      for (let j = i + 1; j < placed.length; j += 1) {
        const a = placed[i]!;
        const b = placed[j]!;
        const separated =
          a.x + a.w + 4 <= b.x ||
          b.x + b.w + 4 <= a.x ||
          a.y + a.h + 4 <= b.y ||
          b.y + b.h + 4 <= a.y;
        expect(separated, `${a.text} overlaps ${b.text}`).toBe(true);
      }
    }
  });
});

describe("concept details", () => {
  const responses = [
    { id: "a", text: "I want feedback on the draft, then I rewrite it myself." },
    { id: "b", text: "Draft feedback only. Do not finish the essay for me." },
    { id: "c", text: "The projector in this room is still fuzzy." },
  ];

  it("opens the lines that use the word, inside its theme", async () => {
    const detail = detailForConcept({ text: "Draft", themeId: "th_1" }, responses, [
      { id: "th_1", label: "Draft & Feedback", summary: "People want notes on a draft.", responseIds: ["a", "b"] },
      { id: "th_2", label: "Projector", summary: "The room itself.", responseIds: ["c"] },
    ]);
    expect(detail.direct).toBe(true);
    expect(detail.themeLabel).toBe("Draft & Feedback");
    expect(detail.quotes.map((quote) => quote.id)).toEqual(["a", "b"]);
  });

  it("keeps a lone theme visible when the wording does not repeat", async () => {
    const detail = detailForConcept({ text: "Board", themeId: "th_2" }, responses, [
      { id: "th_2", label: "Projector", summary: "The room itself.", responseIds: ["c"] },
    ]);
    expect(detail.direct).toBe(false);
    expect(detail.quotes.map((quote) => quote.id)).toEqual(["c"]);
  });
});

describe("room flow", () => {
  it("keeps names and other people's sentences off the student view", async () => {
    const room = await createRoom({
      title: "Wednesday seminar",
      prompt: "What is getting in the way of the discussion?",
      showCloudToStudents: false,
      askForNames: true,
      maxPerPerson: 3,
    });
    expect(room.code).toHaveLength(8);
    expect(room.hostKey).toHaveLength(48);
    const peek = await studentView(room.code, null);
    expect(peek.joined).toBe(false);
    expect(peek.round?.prompt).toBe("");
    expect(peek.responseCount).toBe(0);
    expect(JSON.stringify(peek)).not.toContain("getting in the way");

    const maya = await joinRoom(room.code, "Maya Chen", { clientKey: "maya-device-key-0001" });
    const jonah = await joinRoom(room.code, null, { clientKey: "jonah-device-key-0001" });
    const sentence = "The silence after a hard question is the thing I want us to protect from rushing.";
    await submitResponse(room.code, maya.token, sentence);
    await submitResponse(room.code, jonah.token, "I need a moment before I speak.");

    const host = await hostView(room.code, room.hostKey);
    expect(host.responses.map((response) => response.participant.label).sort()).toEqual([
      "Maya Chen",
      "Unnamed · 1",
    ]);

    const student = await studentView(room.code, jonah.token);
    const encoded = JSON.stringify(student);
    expect(encoded).not.toContain(sentence);
    expect(encoded).not.toContain("Maya Chen");
    expect(student.responseCount).toBe(2);
    expect(student.concepts).toBeNull();
    expect(student.myResponses).toHaveLength(1);
    expect(student.round?.prompt).toMatch(/getting in the way/);

    await setCloudVisibility(room.code, room.hostKey, true);
    const revealed = await studentView(room.code, jonah.token);
    expect(revealed.concepts?.length).toBeGreaterThan(0);
    expect(JSON.stringify(revealed)).not.toContain(sentence);
  });

  it("reuses a device seat so rejoining cannot reset the response cap", async () => {
    const room = await createRoom({
      title: "Cap check",
      prompt: "One thought only.",
      showCloudToStudents: false,
      askForNames: false,
      maxPerPerson: 1,
    });
    const first = await joinRoom(room.code, null, { clientKey: "same-device-key-aaaa" });
    await submitResponse(room.code, first.token, "First and only.");
    const again = await joinRoom(room.code, null, { clientKey: "same-device-key-aaaa" });
    expect(again.participant.id).toBe(first.participant.id);
    expect(again.token).not.toBe(first.token);
    await expect(submitResponse(room.code, again.token, "Trying again.")).rejects.toThrow(
      /already sent/i,
    );
  });

  it("locks a round, caps responses, hides a line from the grouping, and opens the next question", async () => {
    const room = await createRoom({
      title: "Studio",
      prompt: "Where should we start?",
      showCloudToStudents: false,
      askForNames: false,
      maxPerPerson: 1,
    });
    const a = await joinRoom(room.code, "Ignored Name");
    const b = await joinRoom(room.code, "Also ignored");
    const c = await joinRoom(room.code, null);
    expect(a.participant.sharedName).toBe(false);
    const first = await submitResponse(room.code, a.token, "Start with the reading.");
    await submitResponse(room.code, b.token, "Start with a sketch.");
    await submitResponse(room.code, c.token, "Start with a question we can't answer yet.");
    await expect(submitResponse(room.code, a.token, "Another one.")).rejects.toThrow(ChorusError);

    await setLatestLocked(room.code, room.hostKey, true);
    const late = await joinRoom(room.code, null);
    await expect(submitResponse(room.code, late.token, "Too late.")).rejects.toThrow(/closed/);

    await setResponseHidden(room.code, room.hostKey, first.id, true);
    const analysis = await analyzeRound(room.code, room.hostKey);
    const ids = analysis.themes.flatMap((theme) => theme.responseIds);
    expect(ids).not.toContain(first.id);
    expect(ids).toHaveLength(2);

    const next = await openRound(room.code, room.hostKey, "What would you try in the first ten minutes?");
    expect(next.index).toBe(2);
    const host = await hostView(room.code, room.hostKey);
    expect(host.rounds[0]?.status).toBe("locked");
    expect(host.activeRoundId).toBe(next.id);
    await submitResponse(room.code, a.token, "I would read one page aloud.");
    expect((await studentView(room.code, a.token)).round?.prompt).toMatch(/first ten minutes/);

    const markdown = discussionMarkdown(await hostView(room.code, room.hostKey), host.rounds[0]!.id);
    expect(markdown).toContain("Start with a sketch.");
    expect(markdown).not.toContain("Start with the reading.");
  });

  it("rejects a bad host key and deletes a real room", async () => {
    const room = await createRoom({
      title: "Section B",
      prompt: "What should we carry into next week?",
      showCloudToStudents: false,
      askForNames: true,
      maxPerPerson: 3,
    });
    await expect(hostView(room.code, "not-the-key")).rejects.toThrow(/host key/);
    await deleteRoom(room.code, room.hostKey);
    await expect(studentView(room.code, null)).rejects.toThrow(/No room/);
  });

  it("plays and restores a private sample copy without exposing the shared DEMO key", async () => {
    const sample = await openSample();
    expect(sample.code).not.toBe(DEMO_CODE);
    expect(sample.hostKey.length).toBe(48);
    expect(sample.code).toHaveLength(8);
    const before = await hostView(sample.code, sample.hostKey);
    expect(before.responses.length).toBe(SAMPLE_LINES.length);
    expect(before.analyses[0]?.source).toBe("local");
    expect(before.room.title).toBe("How we use AI here");
    expect(before.room.isDemo).toBe(true);

    await startReplay(sample.code, sample.hostKey, { timer: false });
    expect((await hostView(sample.code, sample.hostKey)).responses).toHaveLength(0);
    expect((await hostView(sample.code, sample.hostKey)).replay?.running).toBe(true);
    await pumpReplay();
    const mid = await hostView(sample.code, sample.hostKey);
    expect(mid.responses).toHaveLength(1);
    expect(mid.responses[0]?.text).toBe(SAMPLE_LINES[0]?.text);
    expect(JSON.stringify(await studentView(sample.code, null))).not.toContain(SAMPLE_LINES[0]!.text);

    await restoreDemo(sample.code, sample.hostKey);
    expect((await hostView(sample.code, sample.hostKey)).responses).toHaveLength(SAMPLE_LINES.length);
    expect((await hostView(sample.code, sample.hostKey)).replay).toBeNull();
    // Private sample copies can be deleted; only the shared DEMO code is permanent.
    await deleteRoom(sample.code, sample.hostKey);
    await expect(studentView(sample.code, null)).rejects.toThrow(/No room/);
  });

  it("groups on this machine and never calls an external model", async () => {
    process.env.LLM_API_KEY = "test-key";
    process.env.LLM_MODEL = "test-model";
    const room = await createRoom({
      title: "Lab",
      prompt: "What should we change?",
      showCloudToStudents: false,
      askForNames: true,
      maxPerPerson: 3,
    });
    const a = await joinRoom(room.code, "Ari");
    const b = await joinRoom(room.code, "Noor");
    await submitResponse(room.code, a.token, "Give feedback on the draft, not the final wording.");
    await submitResponse(room.code, b.token, "The paid plan shuts people out.");
    const fetchSpy = vi.fn(async () => new Response("nope", { status: 503 }));
    vi.stubGlobal("fetch", fetchSpy);
    const analysis = await analyzeRound(room.code, room.hostKey);
    expect(analysis.source).toBe("local");
    expect(analysis.model).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(analysis.themes.flatMap((theme) => theme.responseIds)).toHaveLength(2);
  });
});

describe("lens library", () => {
  it("caches one analysis per lens and sorts into custom buckets", async () => {
    const room = await createRoom({
      title: "Buckets",
      prompt: "Sort these claims about sources.",
      showCloudToStudents: false,
      askForNames: false,
      maxPerPerson: 3,
    });
    const a = await joinRoom(room.code, null);
    const b = await joinRoom(room.code, null);
    const c = await joinRoom(room.code, null);
    await submitResponse(room.code, a.token, "Always check a claim against a trusted source.");
    await submitResponse(room.code, b.token, "Models can invent sources that look real.");
    await submitResponse(room.code, c.token, "Maybe the projector is too fuzzy to read.");

    const themes = await analyzeRound(room.code, room.hostKey, null, { lensId: "themes" });
    expect(themes.lensId).toBe("themes");
    expect(themes.layout).toBe("clusters");

    const buckets = await analyzeRound(room.code, room.hostKey, null, {
      lensId: "custom_buckets",
      buckets: ["Accurate", "Misconception", "Aside"],
    });
    expect(buckets.lensId).toBe("custom_buckets");
    expect(buckets.layout).toBe("buckets");
    expect(buckets.themes.map((theme) => theme.label)).toEqual(
      expect.arrayContaining(["Accurate", "Misconception", "Aside"]),
    );
    const allIds = buckets.themes.flatMap((theme) => theme.responseIds);
    expect(new Set(allIds).size).toBe(3);

    const radar = await analyzeRound(room.code, room.hostKey, null, { lensId: "misconceptions" });
    expect(radar.themes.map((theme) => theme.label)).toEqual([
      "Accurate",
      "Partial",
      "Misconception",
      "Aside",
    ]);

    const host = await hostView(room.code, room.hostKey);
    expect(host.lenses.map((lens) => lens.id)).toContain("questions_answers");
    expect(host.lenses.some((lens) => lens.id === "peel")).toBe(true);
    expect(host.lensCategories.some((category) => category.id === "subject" && category.count > 0)).toBe(
      true,
    );
    expect(host.analyses.filter((item) => item.roundId === host.activeRoundId)).toHaveLength(3);
  });

  it("presets the brainstorm into subject categories", async () => {
    const categories = publicCategories();
    expect(categories.map((item) => item.id)).toEqual([
      "core",
      "synthesize",
      "debate",
      "exam",
      "subject",
      "gamified",
      "pulse",
    ]);
    expect(LENSES.length).toBeGreaterThanOrEqual(40);
    expect(LENSES.every((lens) => categories.some((category) => category.id === lens.category))).toBe(
      true,
    );
    const peel = lensById("peel");
    expect(peel.fixedBuckets).toEqual(["Point", "Evidence", "Explain", "Link", "Aside"]);
    const draft = groupLocallyWithLens(peel, "Write a PEEL paragraph", [
      { id: "1", text: "AI drafts need a human reader for tone." },
      { id: "2", text: "For example, the model flattened our thesis." },
      { id: "3", text: "Therefore we should keep peer review." },
    ], null);
    expect(draft.themes.map((theme) => theme.label)).toEqual(
      expect.arrayContaining(["Point", "Evidence", "Explain", "Link", "Aside"]),
    );
  });

  it("pairs questions with answers and flags consensus outliers locally", async () => {
    const items = [
      { id: "q1", text: "Why do drafts need a human reader?" },
      { id: "a1", text: "Because a human catches tone the model flattens." },
      { id: "q2", text: "What should we change about paid tools?" },
      { id: "a2", text: "Share one licensed seat for the class." },
      { id: "o1", text: "I disagree with everyone: ban the tools outright." },
    ];
    const pairs = groupLocallyWithLens(lensById("questions_answers"), "AI in class", items, null);
    expect(pairs.pairs?.length ?? 0).toBeGreaterThan(0);
    expect(pairs.themes.some((theme) => /unanswered/i.test(theme.label) || theme.responseIds.length > 0)).toBe(
      true,
    );
    const ids = pairs.themes.flatMap((theme) => theme.responseIds);
    expect(new Set(ids).size).toBe(items.length);

    const consensus = groupLocallyWithLens(
      lensById("consensus_outliers"),
      SAMPLE_PROMPT,
      SAMPLE_LINES.map((line, index) => ({ id: `s${index}`, text: line.text })),
      null,
    );
    expect(consensus.themes.some((theme) => /outlier/i.test(theme.label))).toBe(true);
    expect(consensus.themes.flatMap((theme) => theme.responseIds)).toHaveLength(SAMPLE_LINES.length);
  });
});

describe("sort race", () => {
  it("parses imports and ranks common errors", async () => {
    const labels = parseLabelLines("Accurate\nMisconception");
    const items = parseItemLines("Invented citation\nCheck the source");
    const key = parseAnswerKey(
      "Invented citation :: Misconception\nCheck the source :: Accurate",
      labels,
    );
    expect(key.get("invented citation")).toBe("Misconception");
    const results = buildSortResults(
      {
        labels: [
          { id: "l1", name: "Accurate" },
          { id: "l2", name: "Misconception" },
        ],
        items: [
          { id: "i1", text: "Invented citation", correctLabelId: "l2" },
          { id: "i2", text: "Check the source", correctLabelId: "l1" },
        ],
        startedAt: 1,
      },
      [
        {
          id: "run1",
          roundId: "r",
          participantId: "p1",
          startedAt: 1,
          finishedAt: 5_000,
          assignments: [
            { itemId: "i1", labelId: "l1" },
            { itemId: "i2", labelId: "l1" },
          ],
        },
        {
          id: "run2",
          roundId: "r",
          participantId: "p2",
          startedAt: 1,
          finishedAt: 4_000,
          assignments: [
            { itemId: "i1", labelId: "l1" },
            { itemId: "i2", labelId: "l1" },
          ],
        },
      ],
      [
        { id: "p1", label: "Maya", sharedName: true },
        { id: "p2", label: "Jon", sharedName: true },
      ],
    );
    expect(items).toHaveLength(2);
    expect(results.standing[0]?.participantId).toBe("p2");
    expect(results.commonErrors[0]?.itemId).toBe("i1");
    expect(results.commonErrors[0]?.wrongRate).toBe(1);
  });

  it("lets students race and shows common errors on the desk", async () => {
    const room = await createRoom({
      title: "Literacy race",
      prompt: "Sort each claim.",
      showCloudToStudents: false,
      askForNames: true,
      maxPerPerson: 1,
      kind: "sort_race",
      sortRace: {
        labels: ["Accurate", "Misconception"],
        items: [
          { text: "Models can invent sources", correctLabel: "Misconception" },
          { text: "Check a claim against a trusted source", correctLabel: "Accurate" },
          { text: "The model feels what you feel", correctLabel: "Misconception" },
        ],
      },
    });
    const host = await hostView(room.code, room.hostKey);
    expect(host.rounds[0]?.kind).toBe("sort_race");
    expect(host.rounds[0]?.sortRace?.startedAt).toBeNull();

    const maya = await joinRoom(room.code, "Maya");
    const before = await studentView(room.code, maya.token);
    expect(before.sortRace?.submitted).toBe(false);
    expect(before.sortRace?.items[0]).not.toHaveProperty("correctLabelId");
    await expect(
      submitSortRace(room.code, maya.token, {
        startedAt: Date.now(),
        assignments: before.sortRace!.items.map((item, index) => ({
          itemId: item.id,
          labelId: before.sortRace!.labels[index % 2]!.id,
        })),
      }),
    ).rejects.toThrow(/start the race/);

    await startSortRace(room.code, room.hostKey);
    const live = await studentView(room.code, maya.token);
    const labels = live.sortRace!.labels;
    const accurate = labels.find((label) => label.name === "Accurate")!.id;
    const wrong = labels.find((label) => label.name === "Misconception")!.id;
    const byText = new Map(live.sortRace!.items.map((item) => [item.text, item.id]));
    await submitSortRace(room.code, maya.token, {
      startedAt: Date.now() - 3_000,
      assignments: [
        { itemId: byText.get("Models can invent sources")!, labelId: accurate },
        { itemId: byText.get("Check a claim against a trusted source")!, labelId: accurate },
        { itemId: byText.get("The model feels what you feel")!, labelId: wrong },
      ],
    });

    const jon = await joinRoom(room.code, "Jon");
    const jonView = await studentView(room.code, jon.token);
    const jonItems = new Map(jonView.sortRace!.items.map((item) => [item.text, item.id]));
    await submitSortRace(room.code, jon.token, {
      startedAt: Date.now() - 2_000,
      assignments: [
        { itemId: jonItems.get("Models can invent sources")!, labelId: accurate },
        { itemId: jonItems.get("Check a claim against a trusted source")!, labelId: accurate },
        { itemId: jonItems.get("The model feels what you feel")!, labelId: wrong },
      ],
    });

    const after = await hostView(room.code, room.hostKey);
    expect(after.rounds[0]?.sortRace?.results.finished).toBe(2);
    expect(after.rounds[0]?.sortRace?.results.standing[0]?.label).toMatch(/Jon|Maya/);
    expect(after.rounds[0]?.sortRace?.results.commonErrors.some((item) => /invent sources/i.test(item.text))).toBe(
      true,
    );

    await openSortRace(room.code, room.hostKey, {
      prompt: "Second heat",
      labels: ["Fact", "Opinion"],
      items: [
        { text: "Water boils at 100C at sea level", correctLabel: "Fact" },
        { text: "This lab is fun", correctLabel: "Opinion" },
        { text: "Ice melts above 0C", correctLabel: "Fact" },
      ],
    });
    expect((await hostView(room.code, room.hostKey)).rounds).toHaveLength(2);
    expect((await hostView(room.code, room.hostKey)).rounds[1]?.kind).toBe("sort_race");
  });
});
