'use strict';
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers');

const { cronScheduledTime, cronTimesBetween } = H.mod;
const local = (y, mo, d, h = 0, mi = 0, s = 0, ms = 0) => new Date(y, mo - 1, d, h, mi, s, ms).getTime();

describe('cronScheduledTime: the time a CRON run stands for, not when its timer fired', () => {
  it('a timer that fired late gives the time it was scheduled for', () => {
    assert.equal(cronScheduledTime('0 * * * *', local(2026, 12, 4, 10, 0, 0, 12)), local(2026, 12, 4, 10));
    assert.equal(cronScheduledTime('0 * * * *', local(2026, 12, 4, 10, 0, 3, 400)), local(2026, 12, 4, 10), 'a busy organ, 3.4 s late');
    assert.equal(cronScheduledTime('0 * * * *', local(2026, 12, 4, 10, 59, 59)), local(2026, 12, 4, 10), 'still the 10:00 run, an hour late');
    assert.equal(cronScheduledTime('35 * * * *', local(2026, 12, 4, 10, 35, 0, 40)), local(2026, 12, 4, 10, 35));
    assert.equal(cronScheduledTime('*/15 * * * *', local(2026, 12, 4, 10, 15, 0, 250)), local(2026, 12, 4, 10, 15));
  });

  it('on time, it is that time; slightly early, the coming time — never the run before', () => {
    assert.equal(cronScheduledTime('0 * * * *', local(2026, 12, 4, 10)), local(2026, 12, 4, 10));
    assert.equal(cronScheduledTime('0 * * * *', local(2026, 12, 4, 9, 59, 59, 700)), local(2026, 12, 4, 10));
  });

  it('reads a seconds field, and the presets of the organ\'s cron library', () => {
    assert.equal(cronScheduledTime('*/10 * * * * *', local(2026, 12, 4, 10, 0, 20, 200)), local(2026, 12, 4, 10, 0, 20));
    assert.equal(cronScheduledTime('@hourly', local(2026, 12, 4, 10, 0, 0, 5)), local(2026, 12, 4, 10));
    assert.equal(cronScheduledTime('@minutely', local(2026, 12, 4, 10, 7, 0, 5)), local(2026, 12, 4, 10, 7));
    // 2026-12-07 is a Monday, 2026-12-05 a Saturday
    assert.equal(cronScheduledTime('@weekdays', local(2026, 12, 7, 0, 0, 0, 50)), local(2026, 12, 7));
    assert.equal(cronScheduledTime('@weekends', local(2026, 12, 5, 0, 0, 0, 50)), local(2026, 12, 5));
  });

  it('reads the expression in the time zone asked', () => {
    assert.equal(
      cronScheduledTime('0 9 * * *', Date.parse('2026-12-04T14:00:00.020Z'), 'America/New_York'),
      Date.parse('2026-12-04T14:00:00.000Z')
    );
  });

  it('throws on an expression it cannot read', () => {
    assert.throws(() => cronScheduledTime('61 * * * *', Date.now()), /61/);
  });
});

describe('cronTimesBetween: every time a CRON expression matches over a period', () => {
  it('lists them in order, bounds included, and stops at the limit', () => {
    const from = local(2026, 12, 4, 8);
    const to = local(2026, 12, 4, 10);
    assert.deepEqual(cronTimesBetween('0 * * * *', from, to), [from, local(2026, 12, 4, 9), to]);
    assert.deepEqual(cronTimesBetween('*/15 * * * *', from, to, { limit: 2 }), [from, local(2026, 12, 4, 8, 15)]);
    assert.deepEqual(cronTimesBetween('@weekdays', local(2026, 12, 4), local(2026, 12, 8)), [local(2026, 12, 4), local(2026, 12, 7), local(2026, 12, 8)]);
  });

  it('a live run fired late stands for the time a replay of the same period runs', () => {
    for (const expression of ['0 * * * *', '35 * * * *', '*/15 * * * *', '0 8 * * 1-5', '*/30 * * * * *']) {
      for (const time of cronTimesBetween(expression, local(2026, 12, 1), local(2026, 12, 8), { limit: 300 })) {
        assert.equal(cronScheduledTime(expression, time + 37), time, `${expression} at ${new Date(time).toISOString()}`);
      }
    }
  });
});
