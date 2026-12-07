"use client";

import { colorForTheme } from "@/lib/colors";
import type { HostResponse, Theme } from "@/lib/types";

export function ColumnBoard({
  overview,
  themes,
  responses,
  tone,
  emptyHint = "Group the room to fill these columns.",
}: {
  overview: string;
  themes: Theme[];
  responses: HostResponse[];
  tone: "paper" | "ink";
  emptyHint?: string;
}) {
  const themeIds = themes.map((theme) => theme.id);
  const byId = new Map(responses.map((response) => [response.id, response]));
  const ink = tone === "ink";

  if (themes.length === 0) {
    return (
      <p className={`font-serif text-2xl ${ink ? "text-[#d7cbb8]" : "text-[#5c5348]"}`}>
        {emptyHint}
      </p>
    );
  }

  return (
    <div className="space-y-4">
      <p className={`max-w-3xl font-serif text-2xl leading-snug ${ink ? "text-[#f3ecdf]" : "text-[#1e1a16]"}`}>
        {overview}
      </p>
      <div
        className={`grid gap-3 ${
          themes.length <= 2
            ? "md:grid-cols-2"
            : themes.length === 3
              ? "md:grid-cols-3"
              : "sm:grid-cols-2 xl:grid-cols-4"
        }`}
      >
        {themes.map((theme) => {
          const quotes = theme.responseIds
            .map((id) => byId.get(id))
            .filter((response): response is HostResponse => Boolean(response))
            .sort((a, b) => a.createdAt - b.createdAt);
          return (
            <article
              key={theme.id}
              className={`flex min-h-48 flex-col rounded-2xl border p-4 ${
                ink ? "border-[#3a332b] bg-[#211c17]" : "border-[#d9cdb8] bg-[#faf6ef]"
              }`}
            >
              <div className="flex items-start gap-2">
                <span
                  className="mt-1.5 size-3 shrink-0 rounded-full"
                  style={{ background: colorForTheme(theme.id, themeIds, tone) }}
                />
                <div className="min-w-0">
                  <h3 className={`font-serif text-xl leading-snug ${ink ? "text-[#f3ecdf]" : "text-[#1e1a16]"}`}>
                    {theme.label}
                  </h3>
                  <p className={`mt-1 text-xs ${ink ? "text-[#d7cbb8]" : "text-[#5c5348]"}`}>
                    {quotes.length} {quotes.length === 1 ? "voice" : "voices"}
                  </p>
                </div>
              </div>
              <p className={`mt-3 text-sm leading-relaxed ${ink ? "text-[#e7dccb]" : "text-[#3c342c]"}`}>
                {theme.summary}
              </p>
              <ul className="mt-4 space-y-3 border-t border-current/10 pt-3">
                {quotes.length === 0 ? (
                  <li className={`text-sm ${ink ? "text-[#8a7d6d]" : "text-[#8a7d6d]"}`}>Empty</li>
                ) : (
                  quotes.map((quote) => (
                    <li
                      key={quote.id}
                      className={`font-serif text-base leading-snug ${ink ? "text-[#f3ecdf]" : "text-[#1e1a16]"}`}
                    >
                      “{quote.text}”
                    </li>
                  ))
                )}
              </ul>
            </article>
          );
        })}
      </div>
    </div>
  );
}
