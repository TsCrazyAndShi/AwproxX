'use strict';
/* Holiday events: their date windows, who can run them and when, and what the staff panel is told. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { EFFECTS, seasonOf, catalogFor, outOfSeason } = require('../server/effects-catalog');
const { staffServer } = require('./staff-helpers');

const fx = (id) => EFFECTS.find((e) => e.id === id);
const at = (s) => new Date(s); // local time, like the server

test('holiday windows: fixed dates, New Year into January, and Thanksgiving week', () => {
  assert.equal(seasonOf(fx('valentine'), at('2027-02-07T00:00')).open, true, 'first day');
  assert.equal(seasonOf(fx('valentine'), at('2027-02-14T23:59')).open, true, 'the whole last day');
  assert.equal(seasonOf(fx('valentine'), at('2027-02-15T00:00')).open, false);
  assert.equal(seasonOf(fx('pride'), at('2027-06-15T12:00')).open, true);
  assert.equal(seasonOf(fx('newyear'), at('2026-12-31T08:00')).open, true);
  assert.equal(seasonOf(fx('newyear'), at('2027-01-02T20:00')).open, true);
  assert.equal(seasonOf(fx('newyear'), at('2027-01-03T00:00')).open, false);
  const tg = seasonOf(fx('thanksgiving'), at('2026-11-24T12:00'));
  assert.deepEqual([tg.open, tg.start.getDate(), tg.end.getDate()], [true, 20, 26], 'Thanksgiving 2026 is Thursday, Nov 26');
  assert.equal(seasonOf(fx('thanksgiving'), at('2027-11-25T12:00')).open, true, 'Thanksgiving 2027 is Nov 25');
  const next = seasonOf(fx('halloween'), at('2026-11-24T12:00'));
  assert.deepEqual([next.open, next.start.getFullYear(), next.start.getMonth(), next.start.getDate()], [false, 2027, 9, 24], 'the next window');
  assert.equal(seasonOf(fx('disto'), at('2026-11-24T12:00')), null, 'other events have no season');
});

test('holiday catalog: staff see when each one runs, and the owner can use them all year', () => {
  const day = at('2026-11-24T12:00');
  const admin = Object.fromEntries(catalogFor(1, day).map((e) => [e.id, e]));
  const owner = Object.fromEntries(catalogFor(3, day).map((e) => [e.id, e]));
  assert.deepEqual([admin.thanksgiving.available, admin.thanksgiving.note], [true, 'In season until Nov 26']);
  assert.deepEqual([admin.valentine.available, admin.valentine.note], [false, 'Back Feb 7']);
  assert.deepEqual([owner.valentine.available, owner.valentine.note], [true, 'Owner preview. In season Feb 7 to Feb 14']);
  assert.equal(admin.disto.available, undefined, 'ordinary events carry no season fields');
  assert.ok(Object.values(admin).every((e) => !('season' in e)), 'the window rules stay on the server');
  assert.equal(outOfSeason(fx('valentine'), 2, day), "Valentine's Day is only available Feb 7 to Feb 14.");
});

test('holiday events through the API', async (t) => {
  let now = at('2026-11-24T12:00');
  const { people, make } = await staffServer(t, { now: () => now });
  await make('olive', 'owner'); await make('adam', 'admin'); await make('cody', 'coowner');
  const start = (who, type) => people[who].c.post('/api/admin/effects', { type, seconds: 5 });
  const stopAll = () => people.olive.c.del('/api/admin/effects');
  await t.test('in season, an admin can run one', async () => {
    assert.equal((await start('adam', 'thanksgiving')).status, 201);
    await stopAll();
  });
  await t.test('out of season, admins and co-owners cannot, and are told when it is back', async () => {
    const r = await start('cody', 'valentine');
    assert.equal(r.status, 403);
    assert.equal(r.json.error, 'out_of_season');
    assert.match(r.json.message, /Feb 7 to Feb 14/);
  });
  await t.test('the owner can run any of them all year', async () => {
    assert.equal((await start('olive', 'halloween')).status, 201);
    await stopAll();
  });
  await t.test('the panel lists them with notes, and the date moves the window', async () => {
    assert.equal((await people.adam.c.get('/api/admin/effects')).json.catalog.find((e) => e.id === 'valentine').note, 'Back Feb 7');
    now = at('2027-02-10T12:00');
    assert.equal((await people.adam.c.get('/api/admin/effects')).json.catalog.find((e) => e.id === 'valentine').available, true);
    assert.equal((await start('cody', 'valentine')).status, 201);
    await stopAll();
  });
  await t.test('the panel is told whether your own screen is connected', async () => {
    assert.deepEqual((await people.adam.c.get('/api/admin/effects')).json.you, { online: false });
  });
});
