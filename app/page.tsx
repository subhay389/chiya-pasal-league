import Link from "next/link";
import { after } from "next/server";
import { rules } from "../lib/rules.ts";
import {
  byEntry, rankDivision, type Division, type MonthTables, type Result,
} from "../lib/season.ts";
import { loadLeague, syncIfStale, type League } from "../lib/store.ts";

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
      <main className="page">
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
          <p>One team goes up and one goes down every month.</p>
        </div>
        <div className="awning" aria-hidden="true" />
      </header>

      <main className="page">
        <nav aria-label="Month">
          {[...tables].reverse().map((t) => (
            <Link
              key={t.month.id}
              href={t === latest ? "/" : `/?month=${t.month.name.toLowerCase()}`}
              aria-current={t === shown ? "page" : undefined}
            >
              {t.month.name}
            </Link>
          ))}
        </nav>
        <p className="status">
          {shown.final ? "Final table" : "In progress"}, gameweeks {shown.month.startEvent} to{" "}
          {shown.month.stopEvent}
        </p>

        <DivisionTable league={league} shown={shown} division="main" event={event} />
        <Swap league={league} shown={shown} started={event >= shown.month.startEvent} />
        {shown.results.some((r) => r.division === "championship") && (
          <DivisionTable league={league} shown={shown} division="championship" event={event} />
        )}

        <History league={league} />

        <section>
          <h2>How it works</h2>
          <ul className="rules">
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
        </section>

        <footer>
          Scores from Fantasy Premier League, updated{" "}
          <time dateTime={league.syncedAt.toISOString()}>
            {league.syncedAt.toLocaleString("en-GB", {
              day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "UTC",
            })}{" "}
            UTC
          </time>
          .
        </footer>
      </main>
    </>
  );
}

type TableProps = { league: League; shown: MonthTables; division: Division; event: number };

function DivisionTable({ league, shown, division, event }: TableProps) {
  const { month, final } = shown;
  const results = shown.results.filter((r) => r.division === division);
  const scores = byEntry(league.scores);
  const before =
    event > month.startEvent
      ? rankDivision(results.map((r) => r.entryId), month, scores, rules, event - 1).map(
          (r) => r.entryId,
        )
      : null;

  return (
    <section className={division}>
      <h2>{NAMES[division]}</h2>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th scope="col">Rank</th>
              <th scope="col" className="team">Team and manager</th>
              <th scope="col">{event ? `GW${event}` : "GW"}</th>
              <th scope="col">Hits</th>
              <th scope="col">
                {month.name.slice(0, 3)}<span className="wide">{month.name.slice(3)}</span>
              </th>
              <th scope="col">Total</th>
            </tr>
          </thead>
          <tbody>
            {results.map((r) => {
              const manager = league.managers.get(r.entryId);
              const week = scores.get(r.entryId)?.find((s) => s.event === event);
              const climbed = before ? before.indexOf(r.entryId) + 1 - r.rank : 0;
              return (
                <tr key={r.entryId} className={r.outcome ?? undefined}>
                  <td className="rank">
                    {r.rank}
                    <Climb places={climbed} />
                  </td>
                  <th scope="row" className="team">
                    <a href={`https://fantasy.premierleague.com/entry/${r.entryId}/event/${event || 1}`}>
                      {manager?.teamName}
                    </a>
                    <span>{manager?.playerName}</span>
                    {r.outcome && (
                      <em>{final ? OUTCOME[r.outcome].done : OUTCOME[r.outcome].pending}</em>
                    )}
                  </th>
                  <td>{week?.points ?? "–"}</td>
                  <td>{r.hitCost ? `−${r.hitCost}` : 0}</td>
                  <td className="month">{r.monthPoints}</td>
                  <td>{r.overall}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

const OUTCOME = {
  promoted: { done: "Promoted", pending: "Promotion place" },
  relegated: { done: "Relegated", pending: "Relegation place" },
};

function Climb({ places }: { places: number }) {
  if (!places) return <span className="climb" aria-hidden="true">•</span>;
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

function Swap({ league, shown, started }: { league: League; shown: MonthTables; started: boolean }) {
  if (!started) return null;
  const up = teams(league, shown.results, "promoted");
  const down = teams(league, shown.results, "relegated");
  return (
    <aside className="swap">
      <p>{shown.final ? `After ${shown.month.name}` : `If ${shown.month.name} ended now`}</p>
      {down && <p className="down"><b aria-hidden="true">↓</b> {down} {shown.final ? "went" : "would go"} down</p>}
      {up && <p className="up"><b aria-hidden="true">↑</b> {up} {shown.final ? "went" : "would go"} up</p>}
    </aside>
  );
}

function History({ league }: { league: League }) {
  const done = league.tables.filter((t) => t.final).reverse();
  if (!done.length) return null;
  return (
    <section>
      <h2>Season so far</h2>
      <div className="scroll">
        <table className="history">
          <thead>
            <tr>
              <th scope="col">Month</th>
              <th scope="col">Top of Chiya Pasal</th>
              <th scope="col">Went up</th>
              <th scope="col">Went down</th>
            </tr>
          </thead>
          <tbody>
            {done.map(({ month, results }) => {
              const winner = results.find((r) => r.division === "main" && r.rank === 1);
              return (
                <tr key={month.id}>
                  <th scope="row">{month.name}</th>
                  <td>{winner && league.managers.get(winner.entryId)?.teamName}</td>
                  <td>{teams(league, results, "promoted") || "–"}</td>
                  <td>{teams(league, results, "relegated") || "–"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
