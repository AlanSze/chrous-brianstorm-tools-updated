"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Brand } from "@/components/brand";
import { api } from "@/components/api";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

type Path = "overview" | "discussion" | "sort_race";

type Step = {
  id: string;
  title: string;
  eyebrow: string;
};

const STEPS: Step[] = [
  { id: "welcome", title: "What Chorus is for", eyebrow: "Start here" },
  { id: "prep", title: "Before the room opens", eyebrow: "Prep" },
  { id: "open", title: "Open a room", eyebrow: "Host" },
  { id: "join", title: "Get students in", eyebrow: "Join" },
  { id: "live", title: "While they write", eyebrow: "Live" },
  { id: "group", title: "Group the room", eyebrow: "Read" },
  { id: "present", title: "Put it on the board", eyebrow: "Present" },
  { id: "next", title: "Next round or a race", eyebrow: "Continue" },
  { id: "practice", title: "Try it once", eyebrow: "Practice" },
];

const PREP_ITEMS = [
  "One question that invites sentences, not yes/no",
  "Projector or shared screen for Present mode",
  "Room code written large, or the join link ready",
  "Decide: names optional, and whether students see the live cloud",
];

const LENSES = [
  {
    id: "themes",
    label: "Themes",
    short: "Everyday clusters of what people are saying.",
  },
  {
    id: "custom_buckets",
    label: "Custom buckets",
    short: "You name the columns; responses sort into them.",
  },
  {
    id: "misconceptions",
    label: "Misconception radar",
    short: "Accurate / Partial / Misconception / Aside.",
  },
  {
    id: "questions_answers",
    label: "Q ↔ A",
    short: "Pairs questions with answers in the same round.",
  },
  {
    id: "consensus",
    label: "Consensus vs outliers",
    short: "What the room shares, and what stands alone.",
  },
] as const;

export function TeacherGuide() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [path, setPath] = useState<Path>("overview");
  const [prepDone, setPrepDone] = useState<Record<number, boolean>>({});
  const [showCloud, setShowCloud] = useState(false);
  const [lensId, setLensId] = useState<(typeof LENSES)[number]["id"]>("themes");
  const [grouped, setGrouped] = useState(false);
  const [openingSample, setOpeningSample] = useState(false);

  const current = STEPS[step]!;
  const prepComplete = PREP_ITEMS.every((_, index) => prepDone[index]);
  const lens = LENSES.find((item) => item.id === lensId) ?? LENSES[0];

  const progress = useMemo(() => ((step + 1) / STEPS.length) * 100, [step]);

  function go(delta: number) {
    setStep((value) => Math.min(STEPS.length - 1, Math.max(0, value + delta)));
  }

  async function openSample() {
    setOpeningSample(true);
    try {
      const room = await api<{ code: string; hostKey: string }>("/api/demo", { method: "POST" });
      localStorage.setItem(`chorus.host.${room.code}`, room.hostKey);
      router.push(`/host/${room.code}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not open the sample.");
      setOpeningSample(false);
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-4 py-8 sm:px-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <Brand />
        <div className="flex flex-wrap gap-2">
          <Link
            href="/"
            className="inline-flex h-11 items-center justify-center rounded-lg border border-border bg-background px-4 text-base font-medium hover:bg-muted"
          >
            Back home
          </Link>
          <Button variant="ochre" size="touch" disabled={openingSample} onClick={() => void openSample()}>
            {openingSample ? "Opening…" : "Open the sample desk"}
          </Button>
        </div>
      </header>

      <section className="overflow-hidden rounded-[2rem] border border-[#d9cdb8] bg-[#faf6ef]">
        <div className="border-b border-[#d9cdb8] px-6 py-5 sm:px-8">
          <p className="text-sm tracking-wide text-[#b8612d] uppercase">Teacher guide</p>
          <h1 className="mt-2 font-serif text-4xl leading-tight text-[#1e1a16] sm:text-5xl">
            Run a live room without a gradebook.
          </h1>
          <p className="mt-3 max-w-2xl text-base leading-relaxed text-[#5c5348]">
            Click through the flow once before class. You can branch into discussion or Sort race, try
            the desk switches here, then open a private sample when you are ready.
          </p>
          <div className="mt-5 h-1.5 overflow-hidden rounded-full bg-[#e8dfd0]">
            <div
              className="h-full rounded-full bg-[#b8612d] transition-[width] duration-300"
              style={{ width: `${progress}%` }}
            />
          </div>
          <p className="mt-2 text-xs tracking-wide text-[#5c5348] uppercase">
            Step {step + 1} of {STEPS.length} · {current.eyebrow}
          </p>
        </div>

        <div className="grid gap-0 lg:grid-cols-[13rem_minmax(0,1fr)]">
          <nav
            aria-label="Guide steps"
            className="flex gap-2 overflow-x-auto border-b border-[#d9cdb8] p-4 lg:flex-col lg:overflow-visible lg:border-r lg:border-b-0 lg:p-5"
          >
            {STEPS.map((item, index) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setStep(index)}
                className={cn(
                  "shrink-0 rounded-xl px-3 py-2 text-left transition-colors",
                  index === step
                    ? "bg-[#1e1a16] text-[#f3ecdf]"
                    : "text-[#5c5348] hover:bg-[#f3ecdf]",
                )}
              >
                <span className="block text-[11px] tracking-wide uppercase opacity-80">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <span className="block text-sm leading-snug">{item.title}</span>
              </button>
            ))}
          </nav>

          <div className="flex flex-col gap-6 p-6 sm:p-8">
            <div>
              <h2 className="font-serif text-3xl text-[#1e1a16]">{current.title}</h2>
            </div>

            {current.id === "welcome" ? (
              <div className="space-y-4 text-[#3c342c]">
                <p className="text-lg leading-relaxed">
                  Chorus is for one sitting: you publish a prompt, students answer in a few sentences,
                  and you group the room into themes, a cloud, tensions, or buckets — then put that on
                  the projector without names.
                </p>
                <ul className="space-y-2 text-sm leading-relaxed text-[#5c5348]">
                  <li>No student accounts. A short room code is enough.</li>
                  <li>Your host key stays in this browser. Keep that tab; it is how you reopen the desk.</li>
                  <li>Grouping stays on this machine. Response text is not sent to an external AI provider.</li>
                </ul>
              </div>
            ) : null}

            {current.id === "prep" ? (
              <div className="space-y-4">
                <p className="text-[#3c342c]">
                  Tick these off before the first student joins. Nothing here creates a room yet.
                </p>
                <ul className="space-y-3">
                  {PREP_ITEMS.map((item, index) => (
                    <li key={item}>
                      <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-[#d9cdb8] bg-white/50 px-4 py-3">
                        <input
                          type="checkbox"
                          className="mt-1 size-4 accent-[#b8612d]"
                          checked={Boolean(prepDone[index])}
                          onChange={(event) =>
                            setPrepDone((prev) => ({ ...prev, [index]: event.target.checked }))
                          }
                        />
                        <span className="text-sm leading-relaxed text-[#3c342c]">{item}</span>
                      </label>
                    </li>
                  ))}
                </ul>
                <p className="text-sm text-[#5c5348]" aria-live="polite">
                  {prepComplete
                    ? "Ready. Move on to opening a room."
                    : `${Object.values(prepDone).filter(Boolean).length} of ${PREP_ITEMS.length} checked.`}
                </p>
              </div>
            ) : null}

            {current.id === "open" ? (
              <div className="space-y-5">
                <p className="text-[#3c342c]">
                  Choose the mode you will teach today. The guide will keep that path in mind for the
                  next steps.
                </p>
                <div className="grid gap-3 sm:grid-cols-3">
                  {(
                    [
                      ["overview", "Both", "Learn the shared desk first."],
                      ["discussion", "Discussion", "Open answers, themes, cloud."],
                      ["sort_race", "Sort race", "Cards, labels, common errors."],
                    ] as const
                  ).map(([id, label, blurb]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setPath(id)}
                      className={cn(
                        "rounded-2xl border px-4 py-4 text-left transition-colors",
                        path === id
                          ? "border-[#1e1a16] bg-[#1e1a16] text-[#f3ecdf]"
                          : "border-[#d9cdb8] bg-white/40 text-[#3c342c] hover:bg-[#f3ecdf]",
                      )}
                    >
                      <span className="block font-serif text-xl">{label}</span>
                      <span className="mt-1 block text-sm opacity-80">{blurb}</span>
                    </button>
                  ))}
                </div>
                <div className="rounded-2xl border border-[#d9cdb8] bg-white/50 p-4 text-sm leading-relaxed text-[#5c5348]">
                  {path === "sort_race" ? (
                    <>
                      On the home page, pick <strong className="text-[#1e1a16]">Sort race</strong>, paste
                      labels and cards (one per line), optionally an answer key as{" "}
                      <code className="rounded bg-[#f3ecdf] px-1">card :: label</code>, then{" "}
                      <strong className="text-[#1e1a16]">Open the race</strong>.
                    </>
                  ) : path === "discussion" ? (
                    <>
                      On the home page, leave mode on <strong className="text-[#1e1a16]">Discussion</strong>,
                      set responses per person (1, 3, or 8), decide on names and the student cloud, then{" "}
                      <strong className="text-[#1e1a16]">Open the room</strong>.
                    </>
                  ) : (
                    <>
                      Both modes share the same desk: room code, Present, lock the round, and open the next
                      question. Discussion groups text; Sort race scores classifications.
                    </>
                  )}
                </div>
              </div>
            ) : null}

            {current.id === "join" ? (
              <div className="space-y-4 text-[#3c342c]">
                <p className="leading-relaxed">
                  Students open <strong>/join</strong> or the link with your code. The code is eight
                  characters (the shared sample code <span className="font-mono">DEMO</span> still works
                  for a quick look).
                </p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="rounded-2xl border border-[#d9cdb8] bg-white/50 p-4">
                    <p className="text-xs tracking-wide text-[#b8612d] uppercase">On the board</p>
                    <p className="mt-2 font-mono text-3xl tracking-[0.25em] text-[#1e1a16]">K7MQ2NPH</p>
                    <p className="mt-2 text-sm text-[#5c5348]">Write the code large. No accounts.</p>
                  </div>
                  <div className="rounded-2xl border border-[#d9cdb8] bg-white/50 p-4">
                    <p className="text-xs tracking-wide text-[#b8612d] uppercase">On your desk</p>
                    <p className="mt-2 text-sm leading-relaxed text-[#5c5348]">
                      The QR on the host desk points at the join page. Keep the host tab open — the host
                      key lives in this browser.
                    </p>
                  </div>
                </div>
                <p className="text-sm text-[#5c5348]">
                  If you asked for names, students can still join unnamed. Names appear only on your desk,
                  never in Present mode.
                </p>
              </div>
            ) : null}

            {current.id === "live" ? (
              <div className="space-y-5">
                <p className="text-[#3c342c]">
                  Responses arrive live. Hide a line that should not enter the grouping. Lock the round
                  when you want writing to stop.
                </p>
                <div className="rounded-2xl border border-[#d9cdb8] bg-white/50 p-5">
                  <div className="flex items-start gap-3">
                    <Switch id="guide-cloud" checked={showCloud} onCheckedChange={setShowCloud} />
                    <Label htmlFor="guide-cloud" className="items-start font-normal">
                      Students can see the live cloud
                      <span className="mt-1 block text-sm text-[#5c5348]">
                        Try the switch. Leave it off if early answers would anchor the room; turn it on
                        when you want the class to see the shape of the discussion.
                      </span>
                    </Label>
                  </div>
                  <div
                    className={cn(
                      "mt-4 rounded-xl border px-4 py-3 text-sm transition-colors",
                      showCloud
                        ? "border-[#b8612d]/40 bg-[#f7efe4] text-[#3c342c]"
                        : "border-[#d9cdb8] bg-[#f3ecdf] text-[#5c5348]",
                    )}
                    aria-live="polite"
                  >
                    {showCloud
                      ? "Student view: cloud visible after they join."
                      : "Student view: prompt and their own sends only — no class cloud yet."}
                  </div>
                </div>
                {(path === "sort_race" || path === "overview") && (
                  <p className="text-sm leading-relaxed text-[#5c5348]">
                    In a Sort race, wait until cards are ready, then start the race from the desk so
                    everyone begins together. Finishes show as standings and common errors — not a
                    discussion cloud.
                  </p>
                )}
              </div>
            ) : null}

            {current.id === "group" ? (
              <div className="space-y-5">
                <p className="text-[#3c342c]">
                  {path === "sort_race"
                    ? "Sort race does not use Group the room — read the standings instead. For discussion rounds, pick a lens:"
                    : "When you have at least two visible responses, pick a lens and group. Same answers, different read."}
                </p>
                {path !== "sort_race" ? (
                  <>
                    <div className="flex flex-wrap gap-2">
                      {LENSES.map((item) => (
                        <Button
                          key={item.id}
                          type="button"
                          size="sm"
                          variant={lensId === item.id ? "default" : "outline"}
                          aria-pressed={lensId === item.id}
                          onClick={() => {
                            setLensId(item.id);
                            setGrouped(false);
                          }}
                        >
                          {item.label}
                        </Button>
                      ))}
                    </div>
                    <p className="text-sm text-[#5c5348]">{lens.short}</p>
                    <div className="flex flex-wrap items-center gap-3">
                      <Button
                        type="button"
                        variant="ochre"
                        onClick={() => setGrouped(true)}
                      >
                        {grouped ? "Grouped (demo)" : "Group the room (demo)"}
                      </Button>
                      <span className="text-sm text-[#5c5348]" aria-live="polite">
                        {grouped
                          ? `Demo result for “${lens.label}” — on the real desk this uses the wording on this machine.`
                          : "This button only demos the guide. Your real desk has the live action."}
                      </span>
                    </div>
                    {grouped ? (
                      <div className="grid gap-2 sm:grid-cols-3">
                        {["Draft & feedback", "Access & tools", "Keeping a voice"].map((theme) => (
                          <div
                            key={theme}
                            className="rounded-xl border border-[#d9cdb8] bg-white/60 px-3 py-3 font-serif text-lg text-[#1e1a16]"
                          >
                            {theme}
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </>
                ) : (
                  <div className="rounded-2xl border border-[#d9cdb8] bg-white/50 p-4 text-sm text-[#5c5348]">
                    After finishes land, look for labels students confuse and cards that split the room.
                    You can still open a discussion round afterward.
                  </div>
                )}
              </div>
            ) : null}

            {current.id === "present" ? (
              <div className="space-y-4 text-[#3c342c]">
                <p className="leading-relaxed">
                  <strong>Present</strong> fills the screen with the cloud, themes/buckets, or tensions —
                  without names. Use it when you want the class to look at the shape of the room together.
                </p>
                <div className="overflow-hidden rounded-2xl border border-[#1e1a16] bg-[#1e1a16] p-5 text-[#f3ecdf]">
                  <p className="text-xs tracking-wide text-[#d7cbb8] uppercase">Present preview</p>
                  <p className="mt-3 font-serif text-3xl leading-tight">What should we change?</p>
                  <div className="mt-5 flex flex-wrap gap-2">
                    {["Draft", "Rewrite", "Paid access", "Voice", "Habit"].map((word) => (
                      <span
                        key={word}
                        className="rounded-full border border-[#3c342c] px-3 py-1 text-sm"
                        style={{ fontSize: word === "Draft" || word === "Voice" ? "1.1rem" : "0.9rem" }}
                      >
                        {word}
                      </span>
                    ))}
                  </div>
                  <p className="mt-4 text-xs text-[#d7cbb8]">Names never appear here.</p>
                </div>
              </div>
            ) : null}

            {current.id === "next" ? (
              <div className="space-y-4 text-[#3c342c]">
                <p className="leading-relaxed">
                  Publish a follow-up as the next round — the previous round locks and stays readable.
                  From an open discussion desk you can also <strong>Start a sort race</strong> as the next
                  round.
                </p>
                <ul className="space-y-2 text-sm leading-relaxed text-[#5c5348]">
                  <li>Copy Markdown from the desk if you want notes after class.</li>
                  <li>Delete the room when the seminar is over (private samples can be deleted; the shared DEMO code cannot).</li>
                  <li>On a sample desk, Replay walks the scripted answers back in; Restore reloads the full sample.</li>
                </ul>
              </div>
            ) : null}

            {current.id === "practice" ? (
              <div className="space-y-5">
                <p className="text-lg leading-relaxed text-[#3c342c]">
                  Best next move: open a private sample desk, press Present, try Group the room, then
                  Watch the sample fill in.
                </p>
                <div className="flex flex-wrap gap-3">
                  <Button variant="ochre" size="touch" disabled={openingSample} onClick={() => void openSample()}>
                    {openingSample ? "Opening…" : "Open the sample desk"}
                  </Button>
                  <Link
                    href="/"
                    className="inline-flex h-11 items-center justify-center rounded-lg border border-border bg-background px-4 text-base font-medium hover:bg-muted"
                  >
                    Host a fresh room
                  </Link>
                </div>
                <p className="text-sm text-[#5c5348]">
                  Path remembered for this visit:{" "}
                  {path === "sort_race"
                    ? "Sort race"
                    : path === "discussion"
                      ? "Discussion"
                      : "Overview of both"}
                  .
                </p>
              </div>
            ) : null}

            <div className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-[#d9cdb8] pt-5">
              <Button type="button" variant="outline" disabled={step === 0} onClick={() => go(-1)}>
                Back
              </Button>
              <div className="flex flex-wrap gap-2">
                {step < STEPS.length - 1 ? (
                  <Button type="button" variant="ochre" onClick={() => go(1)}>
                    Next: {STEPS[step + 1]?.title}
                  </Button>
                ) : (
                  <Button type="button" variant="ochre" disabled={openingSample} onClick={() => void openSample()}>
                    {openingSample ? "Opening…" : "Finish on the sample desk"}
                  </Button>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
