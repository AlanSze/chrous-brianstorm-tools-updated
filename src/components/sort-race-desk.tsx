"use client";

import { useMemo, useState } from "react";
import { api } from "@/components/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { parseAnswerKey, parseItemLines, parseLabelLines } from "@/lib/sort-race";
import type { SortRaceHost } from "@/lib/types";

function formatMs(ms: number) {
  return `${(Math.max(0, ms) / 1000).toFixed(1)}s`;
}

export function SortRaceSetup({
  code,
  hostKey,
  onOpened,
}: {
  code: string;
  hostKey: string;
  onOpened: () => Promise<void> | void;
}) {
  const [prompt, setPrompt] = useState("Sort each idea into the right label.");
  const [labelsRaw, setLabelsRaw] = useState("Accurate\nMisconception\nUnsure");
  const [itemsRaw, setItemsRaw] = useState(
    "AI can invent sources that look real\nAlways check a claim against a trusted source\nThe model understands the room the way a person does",
  );
  const [keyRaw, setKeyRaw] = useState(
    "AI can invent sources that look real :: Misconception\nAlways check a claim against a trusted source :: Accurate\nThe model understands the room the way a person does :: Misconception",
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function open(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const labels = parseLabelLines(labelsRaw);
      const texts = parseItemLines(itemsRaw);
      const key = parseAnswerKey(keyRaw, labels);
      await api(`/api/rooms/${code}/sort-race`, {
        json: {
          action: "open",
          prompt,
          labels,
          items: texts.map((text) => ({
            text,
            correctLabel: key.get(text.toLowerCase()) ?? null,
          })),
        },
        headers: { "x-host-key": hostKey },
      });
      await onOpened();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not open the race.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="space-y-4 rounded-3xl border border-[#d9cdb8] bg-[#faf6ef] p-5" onSubmit={open}>
      <div>
        <h2 className="font-serif text-3xl">Start a sort race</h2>
        <p className="mt-2 text-sm leading-relaxed text-[#5c5348]">
          Import labels and cards. Students race to sort them. With an answer key, you see common
          errors; without one, you see where the class splits.
        </p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="race-prompt">Prompt on the board</Label>
        <Input id="race-prompt" value={prompt} maxLength={280} onChange={(event) => setPrompt(event.target.value)} required />
      </div>
      <div className="space-y-2">
        <Label htmlFor="race-labels">Labels (one per line, or commas)</Label>
        <Textarea id="race-labels" value={labelsRaw} onChange={(event) => setLabelsRaw(event.target.value)} required />
      </div>
      <div className="space-y-2">
        <Label htmlFor="race-items">Cards to sort (one per line)</Label>
        <Textarea id="race-items" value={itemsRaw} onChange={(event) => setItemsRaw(event.target.value)} required />
      </div>
      <div className="space-y-2">
        <Label htmlFor="race-key">Answer key, optional (`card :: label`)</Label>
        <Textarea id="race-key" value={keyRaw} onChange={(event) => setKeyRaw(event.target.value)} />
      </div>
      {error ? <p className="text-sm text-[#9c3b3b]">{error}</p> : null}
      <Button type="submit" size="touch" variant="ochre" disabled={busy}>
        {busy ? "Opening…" : "Open the race"}
      </Button>
    </form>
  );
}

export function SortRaceHostBoard({
  code,
  hostKey,
  race,
  busy,
  onRefresh,
}: {
  code: string;
  hostKey: string;
  race: SortRaceHost;
  busy: boolean;
  onRefresh: () => Promise<void> | void;
}) {
  const [error, setError] = useState<string | null>(null);
  const topErrors = useMemo(() => race.results.commonErrors.slice(0, 8), [race.results.commonErrors]);

  async function start() {
    setError(null);
    try {
      await api(`/api/rooms/${code}/sort-race`, {
        json: { action: "start" },
        headers: { "x-host-key": hostKey },
      });
      await onRefresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not start.");
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        {!race.startedAt ? (
          <Button size="touch" variant="ochre" disabled={busy} onClick={() => void start()}>
            Start the race
          </Button>
        ) : (
          <p className="text-sm text-[#5c5348]">
            Race is live · {race.results.finished} finished · {race.items.length} cards ·{" "}
            {race.labels.length} labels
          </p>
        )}
      </div>
      {error ? <p className="text-sm text-[#9c3b3b]">{error}</p> : null}

      <section className="space-y-3">
        <h2 className="font-serif text-2xl">Standings</h2>
        {race.results.standing.length === 0 ? (
          <p className="text-sm text-[#5c5348]">Waiting for the first finish.</p>
        ) : (
          <ol className="space-y-2">
            {race.results.standing.map((row, index) => (
              <li
                key={row.participantId}
                className="flex flex-wrap items-baseline justify-between gap-2 rounded-2xl border border-[#d9cdb8] bg-[#faf6ef] px-4 py-3"
              >
                <span className="font-serif text-xl">
                  <span className="mr-3 text-[#b8612d]">{index + 1}</span>
                  {row.label}
                </span>
                <span className="text-sm text-[#5c5348]">
                  {row.correct == null ? `${row.total} sorted` : `${row.correct}/${row.total}`}
                  {" · "}
                  {formatMs(row.durationMs)}
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="font-serif text-2xl">
          {race.results.hasAnswerKey ? "Common errors" : "Where the room splits"}
        </h2>
        {topErrors.length === 0 ? (
          <p className="text-sm text-[#5c5348]">
            {race.results.finished < 2
              ? "Need a few finishes before patterns show."
              : "No strong mislabel pattern yet."}
          </p>
        ) : (
          <ul className="space-y-3">
            {topErrors.map((item) => (
              <li key={item.itemId} className="rounded-2xl border border-[#d9cdb8] bg-[#faf6ef] p-4">
                <p className="font-serif text-xl leading-snug">{item.text}</p>
                <p className="mt-2 text-sm text-[#5c5348]">
                  {item.correctLabel ? `Key: ${item.correctLabel} · ` : ""}
                  {Math.round(item.wrongRate * 100)}% off the mark · {item.wrongCount}/{item.total}
                </p>
                <ul className="mt-2 flex flex-wrap gap-2 text-sm">
                  {item.answers.map((answer) => (
                    <li key={answer.labelId} className="rounded-full bg-[#e7dccb] px-3 py-1">
                      {answer.label} · {answer.count}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
