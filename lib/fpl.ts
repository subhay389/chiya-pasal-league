import type { Gameweek, Month, Score } from "./season.ts";

const API = "https://fantasy.premierleague.com/api";

export type Manager = { entryId: number; playerName: string; teamName: string };
export type Snapshot = {
  managers: Manager[];
  months: Month[];
  gameweeks: Gameweek[];
  scores: Score[];
};

type Bootstrap = {
  phases: { id: number; name: string; start_event: number; stop_event: number }[];
  events: { id: number; finished: boolean; data_checked: boolean; is_current: boolean }[];
};
type Standings = {
  standings: {
    has_next: boolean;
    results: { entry: number; entry_name: string; player_name: string }[];
  };
};
type History = {
  current: { event: number; points: number; event_transfers_cost: number }[];
};

const MONTHS = new Set([
  "August", "September", "October", "November", "December",
  "January", "February", "March", "April", "May",
]);

async function get<T>(path: string): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    cache: "no-store",
    headers: { "User-Agent": "Mozilla/5.0 (compatible; mini-league-tables)" },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`FPL returned ${response.status} for ${path}`);
  return response.json() as Promise<T>;
}

/** FPL's phases also hold "Overall" and specials that overlap the months. */
export function parseMonths(phases: Bootstrap["phases"]): Month[] {
  return phases
    .filter((p) => MONTHS.has(p.name))
    .map((p) => ({ id: p.id, name: p.name, startEvent: p.start_event, stopEvent: p.stop_event }));
}

export async function fetchSnapshot(leagueId: number): Promise<Snapshot> {
  const bootstrap = await get<Bootstrap>("/bootstrap-static/");

  const managers: Manager[] = [];
  for (let page = 1, more = true; more; page++) {
    const { standings } = await get<Standings>(
      `/leagues-classic/${leagueId}/standings/?page_standings=${page}`,
    );
    managers.push(
      ...standings.results.map((r) => ({
        entryId: r.entry,
        playerName: r.player_name,
        teamName: r.entry_name,
      })),
    );
    more = standings.has_next;
  }
  if (!managers.length) throw new Error("FPL returned an empty league");

  const scores = await Promise.all(
    managers.map(async ({ entryId }) => {
      const history = await get<History>(`/entry/${entryId}/history/`);
      return history.current.map((w) => ({
        entryId,
        event: w.event,
        points: w.points,
        hitCost: w.event_transfers_cost,
      }));
    }),
  );

  return {
    managers,
    months: parseMonths(bootstrap.phases),
    gameweeks: bootstrap.events.map((e) => ({
      id: e.id,
      settled: e.finished && e.data_checked,
      current: e.is_current,
    })),
    scores: scores.flat(),
  };
}
