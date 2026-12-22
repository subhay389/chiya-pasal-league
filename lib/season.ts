import type { Rules } from "./rules.ts";

export type Division = "main" | "championship";
export type Outcome = "promoted" | "relegated" | null;

export type Month = { id: number; name: string; startEvent: number; stopEvent: number };
/** `settled` means the gameweek is finished and FPL has confirmed its points. */
export type Gameweek = { id: number; settled: boolean; current: boolean };
/** `points` is before transfer hits, which is how FPL reports a gameweek. */
export type Score = { entryId: number; event: number; points: number; hitCost: number };

export type Result = {
  monthId: number;
  entryId: number;
  division: Division;
  rank: number;
  monthPoints: number;
  hitCost: number;
  overall: number;
  outcome: Outcome;
};

export type MonthTables = { month: Month; final: boolean; results: Result[] };

type SeasonInput = {
  entryIds: number[];
  months: Month[];
  gameweeks: Gameweek[];
  scores: Score[];
  rules: Rules;
  /** Results of months that already ended. These never change. */
  frozen?: Result[];
};

const net = (s: Score) => s.points - s.hitCost;

export function byEntry(scores: Score[]): Map<number, Score[]> {
  const map = new Map<number, Score[]>();
  for (const s of scores) map.set(s.entryId, [...(map.get(s.entryId) ?? []), s]);
  return map;
}

/** Orders one division by its month, counting gameweeks up to `throughEvent`. */
export function rankDivision(
  entryIds: number[],
  month: Month,
  scores: Map<number, Score[]>,
  rules: Rules,
  throughEvent = month.stopEvent,
) {
  const tied = rules.tieDecisions[month.name] ?? [];
  const lines = entryIds.map((entryId) => {
    const played = (scores.get(entryId) ?? []).filter((s) => s.event <= throughEvent);
    const inMonth = played.filter((s) => s.event >= month.startEvent);
    return {
      entryId,
      monthPoints: inMonth.reduce((sum, s) => sum + net(s), 0),
      hitCost: inMonth.reduce((sum, s) => sum + s.hitCost, 0),
      overall: played.reduce((sum, s) => sum + net(s), 0),
      weeks: new Map(inMonth.map((s) => [s.event, net(s)])),
    };
  });

  // Head to head: a point for each gameweek won against each team on the same monthly score.
  const headToHead = new Map(
    lines.map((a) => {
      const rivals = lines.filter((b) => b !== a && b.monthPoints === a.monthPoints);
      const wins = rivals.flatMap((b) =>
        [...a.weeks].filter(([event, points]) => points > (b.weeks.get(event) ?? 0)),
      );
      return [a.entryId, wins.length];
    }),
  );

  return lines.sort((a, b) => {
    const order =
      b.monthPoints - a.monthPoints ||
      headToHead.get(b.entryId)! - headToHead.get(a.entryId)! ||
      a.hitCost - b.hitCost ||
      b.overall - a.overall;
    if (order) return order;

    const decidedA = tied.indexOf(a.entryId);
    const decidedB = tied.indexOf(b.entryId);
    if (decidedA >= 0 && decidedB >= 0) return decidedA - decidedB;

    // Still level: the better score in the most recent gameweek wins.
    for (let event = month.stopEvent; event >= month.startEvent; event--) {
      const diff = (b.weeks.get(event) ?? 0) - (a.weeks.get(event) ?? 0);
      if (diff) return diff;
    }
    return a.entryId - b.entryId;
  });
}

/**
 * Plays the season month by month, up to and including the first month that is
 * not over. Outcomes in that last month are what would happen if it ended now.
 */
export function playSeason(input: SeasonInput): MonthTables[] {
  const { rules, gameweeks } = input;
  const scores = byEntry(input.scores);
  const months = [...input.months].sort((a, b) => a.startEvent - b.startEvent);
  const active = new Set(input.entryIds);
  const tables: MonthTables[] = [];

  let main = [...input.entryIds];
  let championship: number[] = [];

  for (const [index, month] of months.entries()) {
    const frozen = (input.frozen ?? []).filter((r) => r.monthId === month.id);
    const weeks = gameweeks.filter((g) => g.id >= month.startEvent && g.id <= month.stopEvent);
    const final =
      frozen.length > 0 ||
      (weeks.length === month.stopEvent - month.startEvent + 1 && weeks.every((g) => g.settled));

    let results = frozen;
    if (!frozen.length) {
      const first = index === 0;
      // Keep at least one team in each division, however small the league gets.
      const down = Math.min(
        first ? rules.firstMonthRelegated : Math.min(rules.monthlySwap, championship.length),
        Math.max(main.length - 1, 0),
      );
      const up = first ? 0 : down;
      const build = (ids: number[], division: Division): Result[] =>
        rankDivision(ids, month, scores, rules).map(
          ({ entryId, monthPoints, hitCost, overall }, i) => ({
            monthId: month.id,
            entryId,
            division,
            rank: i + 1,
            monthPoints,
            hitCost,
            overall,
            outcome:
              division === "main"
                ? i >= ids.length - down
                  ? "relegated"
                  : null
                : i < up
                  ? "promoted"
                  : null,
          }),
        );
      results = [...build(main, "main"), ...build(championship, "championship")];
    }

    tables.push({ month, final, results });
    if (!final) break;

    const inMainNext = (r: Result) =>
      r.outcome === "promoted" || (r.division === "main" && r.outcome !== "relegated");
    main = results.filter((r) => active.has(r.entryId) && inMainNext(r)).map((r) => r.entryId);
    const inMain = new Set(main);
    // Anyone who joins the FPL league after the first month starts at the bottom.
    championship = input.entryIds.filter((id) => !inMain.has(id));
  }

  return tables;
}
