import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseMonths } from "../lib/fpl.ts";
import type { Rules } from "../lib/rules.ts";
import { playSeason, type Gameweek, type MonthTables, type Score } from "../lib/season.ts";

const rules: Rules = { leagueId: 1, firstMonthRelegated: 1, monthlySwap: 1, tieDecisions: {} };
const months = [
  { id: 2, name: "August", startEvent: 1, stopEvent: 2 },
  { id: 3, name: "September", startEvent: 3, stopEvent: 3 },
];
const weeks = (settled: number): Gameweek[] =>
  [1, 2, 3].map((id) => ({ id, settled: id <= settled, current: id === settled }));
const score = (entryId: number, event: number, points: number, hitCost = 0): Score => ({
  entryId, event, points, hitCost,
});
const order = (t: MonthTables, division = "main") =>
  t.results.filter((r) => r.division === division).map((r) => r.entryId);
const moved = (t: MonthTables, outcome: string) =>
  t.results.filter((r) => r.outcome === outcome).map((r) => r.entryId);

test("transfer hits come off the monthly score", () => {
  const [august] = playSeason({
    entryIds: [1, 2], months, gameweeks: weeks(0), rules,
    scores: [score(1, 1, 60, 8), score(2, 1, 55)],
  });
  assert.deepEqual(order(august), [2, 1]);
  assert.equal(august.results[1].monthPoints, 52);
});

test("points reset each month and the teams swap", () => {
  const [august, september] = playSeason({
    entryIds: [1, 2, 3], months, gameweeks: weeks(2), rules,
    scores: [
      score(1, 1, 90), score(2, 1, 60), score(3, 1, 30),
      score(1, 3, 10), score(2, 3, 20), score(3, 3, 5),
    ],
  });
  assert.equal(august.final, true);
  assert.deepEqual(moved(august, "relegated"), [3]);
  assert.equal(september.final, false);
  assert.deepEqual(order(september), [2, 1]);
  assert.deepEqual(moved(september, "relegated"), [1]);
  assert.deepEqual(moved(september, "promoted"), [3]);
  assert.equal(september.results.find((r) => r.entryId === 1)?.monthPoints, 10);
});

test("a tie goes to the team that won more gameweeks", () => {
  // Team 2 wins two of three weeks, though team 1 has fewer hits and a higher overall total.
  const [, september] = playSeason({
    entryIds: [1, 2, 3], gameweeks: [1, 2, 3, 4].map((id) => ({ id, settled: id === 1, current: false })),
    months: [
      { id: 2, name: "August", startEvent: 1, stopEvent: 1 },
      { id: 3, name: "September", startEvent: 2, stopEvent: 4 },
    ],
    rules,
    scores: [
      score(1, 1, 90), score(2, 1, 60), score(3, 1, 0),
      score(1, 2, 40), score(1, 3, 40), score(1, 4, 70),
      score(2, 2, 50), score(2, 3, 54, 4), score(2, 4, 50),
    ],
  });
  assert.deepEqual(september.results.slice(0, 2).map((r) => r.monthPoints), [150, 150]);
  assert.deepEqual(order(september), [2, 1]);
});

test("level head to heads go to fewer hits, then overall total, then the latest gameweek", () => {
  const fewerHits = playSeason({
    entryIds: [1, 2], months, gameweeks: weeks(0), rules,
    scores: [score(1, 1, 54, 4), score(2, 1, 50)],
  });
  assert.deepEqual(order(fewerHits[0]), [2, 1]);

  const overall = playSeason({
    entryIds: [1, 2, 3], months, gameweeks: weeks(2), rules,
    scores: [
      score(1, 1, 40), score(2, 1, 70), score(3, 1, 0),
      score(1, 3, 50), score(2, 3, 50),
    ],
  });
  assert.deepEqual(order(overall[1]), [2, 1]);

  const latest = [score(1, 1, 60), score(1, 2, 40), score(2, 1, 40), score(2, 2, 60)];
  const input = { entryIds: [1, 2], months, gameweeks: weeks(0), scores: latest };
  assert.deepEqual(order(playSeason({ ...input, rules })[0]), [2, 1]);
  const decided = { ...rules, tieDecisions: { August: [1, 2] } };
  assert.deepEqual(order(playSeason({ ...input, rules: decided })[0]), [1, 2]);
});

test("a finished month stays frozen and a late joiner starts in the Championship", () => {
  const scores = [score(1, 1, 90), score(2, 1, 60), score(3, 1, 30)];
  const before = playSeason({ entryIds: [1, 2, 3], months, gameweeks: weeks(2), scores, rules });
  const after = playSeason({
    entryIds: [1, 2, 3, 4], months, gameweeks: weeks(2), rules,
    scores: [...scores, score(3, 2, 500), score(4, 1, 999)],
    frozen: before[0].results,
  });
  assert.deepEqual(after[0].results, before[0].results);
  assert.deepEqual(order(after[1], "championship").sort(), [3, 4]);
});

test("a month is not final until FPL confirms every gameweek", () => {
  const tables = playSeason({
    entryIds: [1, 2], months, gameweeks: weeks(1), rules, scores: [score(1, 1, 5)],
  });
  assert.equal(tables.length, 1);
  assert.equal(tables[0].final, false);
});

test("replays the real season to 22 December 2026", () => {
  const f = JSON.parse(readFileSync(new URL("./fixtures/season.json", import.meta.url), "utf8"));
  const real = {
    entryIds: f.entryIds, months: parseMonths(f.phases), gameweeks: f.gameweeks, scores: f.scores,
  };
  const tables = playSeason({
    ...real,
    rules: { ...rules, firstMonthRelegated: 3, tieDecisions: { August: [2809031, 8705791] } },
  });
  assert.deepEqual(
    tables.map((t) => [t.month.name, moved(t, "relegated"), moved(t, "promoted")]),
    [
      ["August", [8705791, 5909617, 5774029], []],
      ["September", [4490171], [5774029]],
      ["October", [2809031], [5909617]],
      ["November", [5774029], [4490171]],
      ["December", [5909617], [5774029]],
    ],
  );
  assert.deepEqual(tables.map((t) => t.final), [true, true, true, true, false]);
});
