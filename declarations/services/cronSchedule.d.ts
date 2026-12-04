/**
 * The time a CRON run stands for: the latest time the expression matches at or before the moment
 * its timer fired. A timer fires a little after its time — a few ms, longer when the process is
 * busy — so a run stamped with `Date.now()` writes its points at 10:00:00.012 instead of 10:00,
 * and reads "the last hour" from 09:00:00.012. Throws when cron-parser cannot read the expression.
 *
 * @param firedAt - When the timer fired (epoch ms); default now.
 * @param timeZone - IANA zone the expression is read in; default the process's, like the organ.
 */
export declare function cronScheduledTime(expression: string, firedAt?: number, timeZone?: string): number;
/**
 * Every time the expression matches in [from, to], in order — at most `limit` of them. Throws
 * when cron-parser cannot read the expression.
 */
export declare function cronTimesBetween(expression: string, from: number, to: number, { timeZone, limit }?: {
    timeZone?: string;
    limit?: number;
}): number[];
