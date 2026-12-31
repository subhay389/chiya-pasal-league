import { after } from "next/server";
import { rules } from "../lib/rules.ts";
import {
  byEntry, rankDivision, type Division, type MonthTables, type Result,
} from "../lib/season.ts";
import { loadLeague, syncIfStale, type League } from "../lib/store.ts";
import { Months } from "./months.tsx";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const NAMES: Record<Division, string> = {
  main: "Chiya Pasal",
  championship: "Chiya Pasal Championship",
};

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ month?: string | string[] }>;
}) {
  let league = await loadLeague();
  if (!league) {
    await syncIfStale();
    league = await loadLeague();
  } else {
    after(() => syncIfStale().catch((error) => console.error("Sync failed", error)));
  }
  if (!league) {
    return (
      <main className="page loading">
        <h1>Chiya Pasal</h1>
        <p>The first scores are still loading. Refresh in a minute.</p>
      </main>
    );
  }

  const { month: wanted } = await searchParams;
  const { tables } = league;
  const latest = tables[tables.length - 1];
  const shown = tables.find((t) => t.month.name.toLowerCase() === wanted) ?? latest;
  // The gameweek shown: the live one, or the last one of a finished month.
  const event = Math.min(shown.month.stopEvent, league.currentEvent);

  return (
    <>
      <header className="masthead">
        <div className="page">
          <h1>Chiya Pasal</h1>
          <p>
            GW{shown.month.startEvent}–{shown.month.stopEvent} · {shown.final ? "Final" : "In progress"}
          </p>
        </div>
        <div className="awning" aria-hidden="true" />
      </header>

      <main className="page">
        <Months
          items={[...tables].reverse().map((t) => ({
            name: t.month.name,
            href: t === latest ? "/" : `/?month=${t.month.name.toLowerCase()}`,
            current: t === shown,
          }))}
        />

        {/* The key replays the fade when the month changes. */}
        <div key={shown.month.id} className="leagues">
          <Standings league={league} shown={shown} division="main" event={event} />
          {shown.results.some((r) => r.division === "championship") && (
            <Standings league={league} shown={shown} division="championship" event={event} />
          )}
        </div>

        <History league={league} />

        <details className="card rules">
          <summary>Rules</summary>
          <ul>
            <li>Tables rank teams on points scored this month. Everyone restarts from zero next month.</li>
            <li>Each transfer over the free limit costs 4 points, already taken off the month and the total.</li>
            <li>
              The bottom {rules.firstMonthRelegated} went down after the first month. Since then the
              last team in Chiya Pasal swaps with the first in the Championship.
            </li>
            <li>
              Teams level on the month go head to head, with 1 point for each gameweek won. If that is
              level too, fewer points lost to hits decides, then the higher overall total.
            </li>
          </ul>
        </details>

        <footer>
          Fantasy Premier League · Updated{" "}
          <time dateTime={league.syncedAt.toISOString()}>
            {league.syncedAt.toLocaleString("en-GB", {
              day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC",
            })}{" "}
            UTC
          </time>
        </footer>
      </main>
    </>
  );
}

type StandingsProps = { league: League; shown: MonthTables; division: Division; event: number };

function Standings({ league, shown, division, event }: StandingsProps) {
  const { month, final } = shown;
  const started = event >= month.startEvent;
  const results = shown.results.filter((r) => r.division === division);
  const scores = byEntry(league.scores);
  const before =
    event > month.startEvent
      ? rankDivision(results.map((r) => r.entryId), month, scores, rules, event - 1).map(
          (r) => r.entryId,
        )
      : null;

  return (
    <section>
      <header className="label">
        <h2>{NAMES[division]}</h2>
        <span aria-hidden="true">{month.name.slice(0, 3)} pts</span>
      </header>
      {/* Safari drops list semantics from unstyled lists unless the role is explicit. */}
      <ol role="list" className="card">
        {results.map((r) => {
          const manager = league.managers.get(r.entryId);
          const week = scores.get(r.entryId)?.find((s) => s.event === event);
          const climbed = before ? before.indexOf(r.entryId) + 1 - r.rank : 0;
          // Before a month kicks off everyone is level, so nobody is going anywhere yet.
          const outcome = started ? r.outcome : null;
          return (
            <li key={r.entryId} className={outcome ?? undefined}>
              <a
                className="row"
                href={`https://fantasy.premierleague.com/entry/${r.entryId}/event/${event || 1}`}
              >
                <span className="rank">
                  <span className="sr">Rank </span>
                  {r.rank}
                  <Climb places={climbed} />
                </span>
                <span className="team">
                  <strong>{manager?.teamName}</strong>
                  <span className="manager">{manager?.playerName}</span>
                  <span className="meta">
                    {event > 0 && <><span>GW{event} {week?.points ?? "–"}</span> · </>}
                    <span>Total {r.overall}</span>
                    {r.hitCost > 0 && <> · <span>Hits −{r.hitCost}</span></>}
                  </span>
                  {outcome && (
                    <span className="chip">
                      <span aria-hidden="true">{outcome === "promoted" ? "↑" : "↓"}</span>{" "}
                      {final ? OUTCOME[outcome].done : OUTCOME[outcome].pending}
                    </span>
                  )}
                </span>
                <span className="points">
                  {r.monthPoints}
                  <span className="sr"> points in {month.name}</span>
                </span>
              </a>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

const OUTCOME = {
  promoted: { done: "Went up", pending: "Going up" },
  relegated: { done: "Went down", pending: "Going down" },
};

function Climb({ places }: { places: number }) {
  if (!places) return null;
  const label = `${places > 0 ? "Up" : "Down"} ${Math.abs(places)} since last gameweek`;
  return (
    <span className={places > 0 ? "climb up" : "climb down"} role="img" aria-label={label} title={label}>
      {places > 0 ? "▲" : "▼"}
    </span>
  );
}

const listed = new Intl.ListFormat("en", { type: "conjunction" });

function teams(league: League, results: Result[], outcome: Result["outcome"]) {
  return listed.format(
    results
      .filter((r) => r.outcome === outcome)
      .map((r) => league.managers.get(r.entryId)?.teamName ?? "A former team"),
  );
}

function History({ league }: { league: League }) {
  const done = league.tables.filter((t) => t.final).reverse();
  if (!done.length) return null;
  return (
    <section>
      <header className="label">
        <h2>Monthly winners</h2>
      </header>
      <ol role="list" className="winners">
        {done.map(({ month, results }) => {
          const winner = results.find((r) => r.division === "main" && r.rank === 1);
          const up = teams(league, results, "promoted");
          const down = teams(league, results, "relegated");
          return (
            <li key={month.id} className="card">
              <h3>{month.name}</h3>
              <strong>{winner && league.managers.get(winner.entryId)?.teamName}</strong>
              {up && <p><span className="up" role="img" aria-label="Went up:">↑</span> {up}</p>}
              {down && <p><span className="down" role="img" aria-label="Went down:">↓</span> {down}</p>}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
