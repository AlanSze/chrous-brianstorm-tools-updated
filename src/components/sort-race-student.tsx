"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/components/api";
import { Button } from "@/components/ui/button";
import type { SortRaceStudent as SortRaceStudentView } from "@/lib/types";

function formatMs(ms: number) {
  const seconds = Math.max(0, ms) / 1000;
  return `${seconds.toFixed(1)}s`;
}

function wallClock() {
  return Date.now();
}

export function SortRaceStudent({
  code,
  token,
  race,
  locked,
  onDone,
}: {
  code: string;
  token: string;
  race: SortRaceStudentView;
  locked: boolean;
  onDone: () => Promise<void> | void;
}) {
  const byId = useMemo(
    () => new Map(race.items.map((item) => [item.id, item])),
    [race.items],
  );
  const order = race.itemOrder.filter((id) => byId.has(id));
  const [index, setIndex] = useState(0);
  const [picks, setPicks] = useState<Record<string, string>>({});
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const startedAtRef = useRef<number | null>(null);

  useEffect(() => {
    startedAtRef.current = startedAt;
  }, [startedAt]);

  useEffect(() => {
    if (race.submitted || !race.startedAt || startedAt == null) return;
    const timer = window.setInterval(() => {
      const start = startedAtRef.current;
      if (start == null) return;
      setElapsedMs(wallClock() - start);
    }, 200);
    return () => window.clearInterval(timer);
  }, [race.startedAt, race.submitted, startedAt]);

  const currentId = order[index] ?? null;
  const current = currentId ? byId.get(currentId) : null;
  const doneCount = Object.keys(picks).length;

  async function choose(labelId: string) {
    if (!currentId || race.submitted || locked || busy) return;
    if (!race.startedAt) {
      setError("Wait for the teacher to start the race.");
      return;
    }
    const stamp = startedAt ?? wallClock();
    if (startedAt == null) {
      setStartedAt(stamp);
      setElapsedMs(0);
    }
    const next = { ...picks, [currentId]: labelId };
    setPicks(next);
    if (index < order.length - 1) {
      setIndex(index + 1);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api(`/api/rooms/${code}/sort-race`, {
        json: {
          action: "submit",
          startedAt: stamp,
          assignments: Object.entries(next).map(([itemId, nextLabel]) => ({
            itemId,
            labelId: nextLabel,
          })),
        },
        headers: { "x-participant-token": token },
      });
      await onDone();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not finish the race.");
    } finally {
      setBusy(false);
    }
  }

  if (race.submitted && race.myResult) {
    return (
      <section className="space-y-3 rounded-3xl border border-[#d9cdb8] bg-[#faf6ef] p-5">
        <p className="text-sm tracking-wide text-[#b8612d] uppercase">Finished</p>
        <h2 className="font-serif text-3xl">You’re on the board.</h2>
        <p className="text-sm text-[#5c5348]">
          {race.myResult.correct == null
            ? `Sorted ${race.myResult.total} cards in ${formatMs(race.myResult.durationMs)}.`
            : `${race.myResult.correct} of ${race.myResult.total} correct · ${formatMs(race.myResult.durationMs)}.`}
        </p>
        <p className="text-sm text-[#5c5348]">
          The teacher can see common mislabels without putting your name on the projector.
        </p>
      </section>
    );
  }

  if (!race.startedAt) {
    return (
      <section className="space-y-3 rounded-3xl border border-[#d9cdb8] bg-[#faf6ef] p-5">
        <p className="text-sm tracking-wide text-[#b8612d] uppercase">Sort race</p>
        <h2 className="font-serif text-3xl">Waiting for the start.</h2>
        <p className="text-sm leading-relaxed text-[#5c5348]">
          {race.items.length} cards · {race.labels.length} labels. When the teacher starts, sort each
          card as fast as you can.
        </p>
      </section>
    );
  }

  if (locked) {
    return (
      <section className="rounded-3xl border border-[#d9cdb8] bg-[#faf6ef] p-5">
        <h2 className="font-serif text-3xl">This race is closed.</h2>
      </section>
    );
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm tracking-wide text-[#b8612d] uppercase">Sort race</p>
          <p className="mt-1 text-sm text-[#5c5348]">
            Card {Math.min(index + 1, order.length)} of {order.length}
            {startedAt != null ? ` · ${formatMs(elapsedMs)}` : ""}
          </p>
        </div>
        <p className="text-sm text-[#5c5348]">{doneCount} placed</p>
      </div>

      {current ? (
        <div className="rounded-[1.8rem] border border-[#d9cdb8] bg-[#faf6ef] px-5 py-10 text-center">
          <p className="font-serif text-3xl leading-snug sm:text-4xl">{current.text}</p>
        </div>
      ) : null}

      <div className="grid gap-2 sm:grid-cols-2">
        {race.labels.map((label) => (
          <Button
            key={label.id}
            type="button"
            size="touch"
            variant="outline"
            disabled={busy}
            className="h-auto min-h-11 whitespace-normal py-3 text-left"
            onClick={() => void choose(label.id)}
          >
            {label.name}
          </Button>
        ))}
      </div>
      {error ? <p className="text-sm text-[#9c3b3b]">{error}</p> : null}
      {busy ? <p className="text-sm text-[#5c5348]">Sending your run…</p> : null}
    </section>
  );
}
