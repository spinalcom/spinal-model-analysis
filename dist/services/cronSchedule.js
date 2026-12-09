"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.cronScheduledTime = cronScheduledTime;
exports.cronTimesBetween = cronTimesBetween;
const cron_parser_1 = require("cron-parser");
/**
 * CRON schedules, read the way the analysis organ's `cron` jobs read them (5 fields, or 6 with the
 * seconds first, in the process's time zone), with cron-parser. One definition of "when a CRON
 * trigger fires", shared by the organ (the time a live run stands for) and by replays (every run
 * of a period), so a replayed run lands on the very point the live run wrote.
 */
/** The `cron` library's presets that cron-parser does not know, as the expressions `cron` gives them. */
const CRON_ONLY_PRESETS = {
    '@minutely': '0 * * * * *',
    '@secondly': '* * * * * *',
    '@weekdays': '0 0 0 * * 1-5',
    '@weekends': '0 0 0 * * 0,6',
};
/**
 * A timer that fires early by less than this still stands for the coming time. The organ's `cron`
 * library never fires early (woken before its time, it waits again), so this is a safety net: a run
 * stamped one period early would overwrite the point of the run before. Under half a second, the
 * shortest spacing a cron expression can have being one second.
 */
const EARLY_FIRE_MS = 499;
const processTimeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
function parse(expression, currentDate, endDate, timeZone) {
    var _a;
    return (0, cron_parser_1.parseExpression)((_a = CRON_ONLY_PRESETS[expression.trim()]) !== null && _a !== void 0 ? _a : expression, {
        currentDate: new Date(currentDate),
        ...(endDate !== undefined ? { endDate: new Date(endDate) } : {}),
        // The process's own zone is the default — and 4× faster than naming it.
        ...(timeZone && timeZone !== processTimeZone() ? { tz: timeZone } : {}),
    });
}
/**
 * The time a CRON run stands for: the latest time the expression matches at or before the moment
 * its timer fired. A timer fires a little after its time — a few ms, longer when the process is
 * busy — so a run stamped with `Date.now()` writes its points at 10:00:00.012 instead of 10:00,
 * and reads "the last hour" from 09:00:00.012. Throws when cron-parser cannot read the expression.
 *
 * @param firedAt - When the timer fired (epoch ms); default now.
 * @param timeZone - IANA zone the expression is read in; default the process's, like the organ.
 */
function cronScheduledTime(expression, firedAt = Date.now(), timeZone) {
    return parse(expression, firedAt + EARLY_FIRE_MS + 1, undefined, timeZone).prev().getTime();
}
/**
 * Every time the expression matches in [from, to], in order — at most `limit` of them. Throws
 * when cron-parser cannot read the expression.
 */
function cronTimesBetween(expression, from, to, { timeZone, limit = Number.POSITIVE_INFINITY } = {}) {
    const schedule = parse(expression, from - 1, to, timeZone);
    const times = [];
    while (times.length < limit) {
        let next;
        try {
            next = schedule.next(); // throws past `to` (hasNext() would compute every step twice)
        }
        catch {
            break;
        }
        times.push(next.getTime());
    }
    return times;
}
//# sourceMappingURL=cronSchedule.js.map