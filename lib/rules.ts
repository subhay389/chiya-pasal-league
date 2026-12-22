export type Rules = {
  /** FPL classic league that supplies the teams. */
  leagueId: number;
  /** Teams relegated after the first month, which creates the Championship. */
  firstMonthRelegated: number;
  /** Teams that swap places after every later month. */
  monthlySwap: number;
  /**
   * Ties the normal rules can't separate, settled by hand. The key is the FPL
   * month name and the value lists entry ids, the team that finishes higher first.
   */
  tieDecisions: Record<string, number[]>;
};

/** Changing anything here makes the next sync replay the season from August. */
export const rules: Rules = {
  leagueId: 1264466,
  firstMonthRelegated: 3,
  monthlySwap: 1,
  tieDecisions: {
    // asdf and Nitish's Team both had 150 points, no hits, 150 overall and one gameweek win each.
    August: [2809031, 8705791],
  },
};
