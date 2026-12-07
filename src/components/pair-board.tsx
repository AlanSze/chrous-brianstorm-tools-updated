"use client";

import type { AnalysisPair, HostResponse, Theme } from "@/lib/types";

export function PairBoard({
  overview,
  pairs,
  themes,
  responses,
  tone,
}: {
  overview: string;
  pairs: AnalysisPair[];
  themes: Theme[];
  responses: HostResponse[];
  tone: "paper" | "ink";
}) {
  const byId = new Map(responses.map((response) => [response.id, response]));
  const ink = tone === "ink";
  const unanswered =
    themes.find((theme) => /unanswered/i.test(theme.label))?.responseIds.map((id) => byId.get(id)).filter(Boolean) ??
    [];

  if (pairs.length === 0 && unanswered.length === 0 && themes.length === 0) {
    return (
      <p className={`font-serif text-2xl ${ink ? "text-[#d7cbb8]" : "text-[#5c5348]"}`}>
        Group with Questions ↔ answers to match the room.
      </p>
    );
  }

  return (
    <div className="space-y-5">
      <p className={`max-w-3xl font-serif text-2xl leading-snug ${ink ? "text-[#f3ecdf]" : "text-[#1e1a16]"}`}>
        {overview}
      </p>

      {unanswered.length > 0 ? (
        <section className="space-y-3">
          <h3 className={`font-serif text-2xl ${ink ? "text-[#f3ecdf]" : "text-[#1e1a16]"}`}>
            Unanswered questions
          </h3>
          <ul className="space-y-2">
            {unanswered.map((quote) =>
              quote ? (
                <li
                  key={quote.id}
                  className={`rounded-2xl border px-4 py-3 font-serif text-lg leading-snug ${
                    ink ? "border-[#5c3b2a] bg-[#2a1c16] text-[#f3ecdf]" : "border-[#e2b89a] bg-[#fff4ec] text-[#1e1a16]"
                  }`}
                >
                  “{quote.text}”
                </li>
              ) : null,
            )}
          </ul>
        </section>
      ) : null}

      <section className="space-y-3">
        <h3 className={`font-serif text-2xl ${ink ? "text-[#f3ecdf]" : "text-[#1e1a16]"}`}>Matched</h3>
        {pairs.length === 0 ? (
          <p className={`text-sm ${ink ? "text-[#d7cbb8]" : "text-[#5c5348]"}`}>No clear pairs yet.</p>
        ) : (
          <ul className="space-y-3">
            {pairs.map((pair) => {
              const questions = pair.questionIds
                .map((id) => byId.get(id))
                .filter((response): response is HostResponse => Boolean(response));
              const answers = pair.answerIds
                .map((id) => byId.get(id))
                .filter((response): response is HostResponse => Boolean(response));
              return (
                <li
                  key={pair.id}
                  className={`grid gap-3 rounded-2xl border p-4 md:grid-cols-2 ${
                    ink ? "border-[#3a332b] bg-[#211c17]" : "border-[#d9cdb8] bg-[#faf6ef]"
                  }`}
                >
                  <div>
                    <p className={`text-xs tracking-wide uppercase ${ink ? "text-[#d7cbb8]" : "text-[#b8612d]"}`}>
                      Question
                    </p>
                    <ul className="mt-2 space-y-2">
                      {questions.map((quote) => (
                        <li key={quote.id} className={`font-serif text-lg leading-snug ${ink ? "text-[#f3ecdf]" : "text-[#1e1a16]"}`}>
                          “{quote.text}”
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <p className={`text-xs tracking-wide uppercase ${ink ? "text-[#d7cbb8]" : "text-[#b8612d]"}`}>
                      Answer
                    </p>
                    <ul className="mt-2 space-y-2">
                      {answers.map((quote) => (
                        <li key={quote.id} className={`font-serif text-lg leading-snug ${ink ? "text-[#f3ecdf]" : "text-[#1e1a16]"}`}>
                          “{quote.text}”
                        </li>
                      ))}
                    </ul>
                    <p className={`mt-3 text-sm leading-relaxed ${ink ? "text-[#e7dccb]" : "text-[#3c342c]"}`}>
                      {pair.summary}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
