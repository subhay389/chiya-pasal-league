import pg from "pg";
import { fetchSnapshot, type Manager, type Snapshot } from "./fpl.ts";
import { rules } from "./rules.ts";
import { playSeason, type MonthTables, type Result, type Score } from "./season.ts";

const STALE_MINUTES = 5;

let pool: pg.Pool | undefined;
function db() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  pool ??= new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 5 });
  return pool;
}

const RESULT_COLUMNS = `month_id as "monthId", entry_id as "entryId", division, rank,
  month_points as "monthPoints", hit_cost as "hitCost", overall, outcome`;

export type League = {
  managers: Map<number, Manager>;
  scores: Score[];
  currentEvent: number;
  syncedAt: Date;
  tables: MonthTables[];
};

export async function loadLeague(): Promise<League | null> {
  const [state, managers, months, gameweeks, scores, frozen] = await Promise.all([
    db().query("select synced_at from sync_state where id = 1"),
    db().query(
      `select entry_id as "entryId", player_name as "playerName", team_name as "teamName", active
       from managers`,
    ),
    db().query(
      `select id, name, start_event as "startEvent", stop_event as "stopEvent" from months`,
    ),
    db().query("select id, settled, current from gameweeks"),
    db().query(`select entry_id as "entryId", event, points, hit_cost as "hitCost" from scores`),
    db().query<Result>(`select ${RESULT_COLUMNS} from month_results order by month_id, division, rank`),
  ]);
  const syncedAt = state.rows[0]?.synced_at;
  if (!syncedAt) return null;

  return {
    managers: new Map(managers.rows.map((m) => [m.entryId, m])),
    scores: scores.rows,
    currentEvent: gameweeks.rows.find((g) => g.current)?.id ?? 0,
    syncedAt,
    tables: playSeason({
      entryIds: managers.rows.filter((m) => m.active).map((m) => m.entryId),
      months: months.rows,
      gameweeks: gameweeks.rows,
      scores: scores.rows,
      frozen: frozen.rows,
      rules,
    }),
  };
}

/** Pulls fresh data from FPL, at most once every few minutes across all visitors. */
export async function syncIfStale(): Promise<boolean> {
  const claim = await db().query(
    `update sync_state set attempted_at = now()
     where id = 1 and (attempted_at is null or attempted_at < now() - make_interval(mins => $1))`,
    [STALE_MINUTES],
  );
  if (!claim.rowCount) return false;
  await save(await fetchSnapshot(rules.leagueId));
  return true;
}

export async function save(data: Snapshot) {
  const client = await db().connect();
  // One JSON parameter per table keeps each write to a single statement.
  const rows = (sql: string, values: unknown[]) => client.query(sql, [JSON.stringify(values)]);
  try {
    await client.query("begin");
    await client.query("select 1 from sync_state where id = 1 for update");

    await client.query("update managers set active = false");
    await rows(
      `insert into managers (entry_id, player_name, team_name)
       select "entryId", "playerName", "teamName"
       from jsonb_to_recordset($1::jsonb) as x("entryId" int, "playerName" text, "teamName" text)
       on conflict (entry_id) do update set
         player_name = excluded.player_name, team_name = excluded.team_name, active = true`,
      data.managers,
    );
    await rows(
      `insert into months (id, name, start_event, stop_event)
       select id, name, "startEvent", "stopEvent"
       from jsonb_to_recordset($1::jsonb) as x(id int, name text, "startEvent" int, "stopEvent" int)
       on conflict (id) do update set
         name = excluded.name, start_event = excluded.start_event, stop_event = excluded.stop_event`,
      data.months,
    );
    await rows(
      `insert into gameweeks (id, settled, current)
       select id, settled, current
       from jsonb_to_recordset($1::jsonb) as x(id int, settled boolean, current boolean)
       on conflict (id) do update set settled = excluded.settled, current = excluded.current`,
      data.gameweeks,
    );
    await rows(
      `insert into scores (entry_id, event, points, hit_cost)
       select "entryId", event, points, "hitCost"
       from jsonb_to_recordset($1::jsonb) as x("entryId" int, event int, points int, "hitCost" int)
       on conflict (entry_id, event) do update set
         points = excluded.points, hit_cost = excluded.hit_cost`,
      data.scores,
    );

    const rulesKey = JSON.stringify(rules);
    const state = await client.query("select rules from sync_state where id = 1");
    if (state.rows[0].rules !== rulesKey) await client.query("delete from month_results");

    const frozen = await client.query<Result>(`select ${RESULT_COLUMNS} from month_results`);
    const done = new Set(frozen.rows.map((r) => r.monthId));
    const tables = playSeason({
      entryIds: data.managers.map((m) => m.entryId),
      months: data.months,
      gameweeks: data.gameweeks,
      scores: data.scores,
      frozen: frozen.rows,
      rules,
    });
    await rows(
      `insert into month_results
         (month_id, entry_id, division, rank, month_points, hit_cost, overall, outcome)
       select "monthId", "entryId", division, rank, "monthPoints", "hitCost", overall, outcome
       from jsonb_to_recordset($1::jsonb) as x("monthId" int, "entryId" int, division text,
         rank int, "monthPoints" int, "hitCost" int, overall int, outcome text)`,
      tables.filter((t) => t.final && !done.has(t.month.id)).flatMap((t) => t.results),
    );

    await client.query("update sync_state set synced_at = now(), rules = $1 where id = 1", [rulesKey]);
    await client.query("commit");
  } catch (error) {
    await client.query("rollback");
    throw error;
  } finally {
    client.release();
  }
}
