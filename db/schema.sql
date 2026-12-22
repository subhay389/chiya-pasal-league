create table if not exists managers (
  entry_id    integer primary key,
  player_name text not null,
  team_name   text not null,
  active      boolean not null default true
);

create table if not exists months (
  id          integer primary key,
  name        text not null,
  start_event integer not null,
  stop_event  integer not null
);

create table if not exists gameweeks (
  id      integer primary key,
  settled boolean not null,
  current boolean not null
);

create table if not exists scores (
  entry_id integer not null references managers,
  event    integer not null,
  points   integer not null,
  hit_cost integer not null,
  primary key (entry_id, event)
);

-- Final tables of finished months. Written once, when FPL confirms the month.
create table if not exists month_results (
  month_id     integer not null references months,
  entry_id     integer not null references managers,
  division     text not null check (division in ('main', 'championship')),
  rank         integer not null,
  month_points integer not null,
  hit_cost     integer not null,
  overall      integer not null,
  outcome      text check (outcome in ('promoted', 'relegated')),
  primary key (month_id, entry_id)
);

create table if not exists sync_state (
  id           integer primary key check (id = 1),
  attempted_at timestamptz,
  synced_at    timestamptz,
  rules        text
);

insert into sync_state (id) values (1) on conflict do nothing;
