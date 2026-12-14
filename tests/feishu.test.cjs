const test = require("node:test");
const assert = require("node:assert/strict");
const { review, productionDate, checkBase } = require("../scripts/review-feishu.cjs");

test("an outdated or missing base cannot be published", () => {
  assert.throws(() => checkBase("old","new"), /changed/);
  assert.throws(() => checkBase("",""), /changed/);
  assert.doesNotThrow(() => checkBase("current","current"));
});

const date = "2026-01-31";
const base = { dailyRecords: [{ date: "2025-12-30" }], qualityByDate: { old: {} }, thicknessByDate: { old: {} } };
const day = { goodKg: 900, rejectKg: 200, badProductKg: 17, flakesKg: 60, purgingKg: 3,
  lossKg: 20, totalKg: 1200, goodRolls: 3, badRolls: 1, crushed: 90 };
const empty = Object.fromEntries(Object.keys(day).map(k => [k, 0]));
const input = {
  month: "2026-01", rows: [{ date, day, night: empty }],
  totals: { ...day }, details: { [date]: { day: { totalKg: 1200, goodKg: 900, lineSpeed: 1234,
    spec: "A 450MM * 0.350MM", hours: [1,0,0,0], customer:"PRIVATE" } } }
};

test("uses shift start date in Malaysia including month boundaries", () => {
  assert.equal(productionDate("2026-02-01T07:59:59+08:00"),date);
  assert.equal(productionDate("2026-02-01T08:00:00+08:00"),"2026-02-01");
});

test("keeps reviewed weights separate from roll counts, never leaks unrequested columns", () => {
  const { payload, changes } = review(base, input);
  const r = payload.dailyRecords.at(-1);
  assert.equal(r.productionBreakdown.rejectKg, 217);
  assert.equal(r.productionBreakdown.totalKg, 1200);
  assert.equal(r.goodRate, 75);
  assert.equal(r.downtime.changeover,60);
  assert.equal(r.shifts.day.goodRolls,3);
  assert.equal(r.shifts.night,null);
  assert.deepEqual(changes,[date]);
  assert.deepEqual(payload.dailyRecords[0],base.dailyRecords[0]);
  assert.deepEqual(payload.qualityByDate,base.qualityByDate);
  assert.deepEqual(payload.thicknessByDate,base.thicknessByDate);
  assert.doesNotMatch(JSON.stringify(payload),/PRIVATE|crushed/);
  assert.deepEqual(review(payload,input).changes,[]);
  assert.equal(base.dailyRecords.length,1);
});

test("rejects incomplete, inconsistent and impossible updates", () => {
  for (const change of [
    x=>delete x.rows[0].night, x=>x.rows.push(x.rows[0]), x=>x.rows[0].day.goodKg=null,
    x=>x.rows[0].day.totalKg++, x=>x.totals.rejectKg++, x=>x.details[date].day.hours[0]=13,
    x=>x.rows[0].date="2026-02-01", x=>x.details[date].day.goodKg++, x=>x.rows=[]
  ]) {
    const x=structuredClone(input);
    change(x);
    assert.throws(()=>review(base,x));
  }
});

test("late night report replaces pending state but stale day cannot erase it", () => {
  const first=review(base,input).payload;
  const both=structuredClone(input);
  both.rows[0].night={...day};
  both.details[date].night={...input.details[date].day,lineSpeed:1150};
  both.totals=Object.fromEntries(Object.entries(day).map(([k,v])=>[k,v*2]));
  const next=review(first,both).payload;
  assert.equal(next.dailyRecords.at(-1).productionBreakdown.goodKg,1800);
  assert.equal(next.dailyRecords.at(-1).lineSpeed,1150);
  assert.throws(()=>review(next,input),/night/);
  assert.throws(()=>review({dailyRecords:[{date,nightRollsKg:[12]}]},input),/night/);
});

test("a single shift cannot replace legacy production without two verified shifts",()=>{
  const stored={date,productionBreakdown:{goodKg:1800},dayRollsKg:[900],nightRollsKg:[]};
  assert.throws(()=>review({dailyRecords:[stored]},input),/legacy/);
});
