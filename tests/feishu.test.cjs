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

const numberedShift = { goodKg:1, rejectKg:2, flakesKg:3, purgingKg:4, lossKg:5,
  badProductKg:6, totalKg:21, goodRolls:0, badRolls:0 };
function template(date) {
  return { date, dayRollsKg:[], nightRollsKg:[], shifts:{day:numberedShift,night:numberedShift},
    productionBreakdown:{goodKg:2,rejectKg:16,flakesKg:6,purgingKg:8,lossKg:10,totalKg:42},
    downtime:{changeover:0,production:0,equipment:0,maintenance:0},downtimeUnverified:true };
}

test("verified shifts replace only their own Excel counters and never select later templates",()=>{
  const first = "2026-01-30";
  const stored = {...base,dailyRecords:[...base.dailyRecords,template(first),template(date)]};
  const before = structuredClone(stored);
  const report = {...input, rows:[{date:first,day,night:empty},{date,day:empty,night:empty}],
    details:{[first]:input.details[date]}};
  const {payload,changes} = review(stored,report);
  assert.deepEqual(changes,[first]);
  assert.equal(payload.selectedDate,first);
  assert.equal(payload.dailyRecords[1].shifts.night,null);
  assert.equal(payload.dailyRecords[1].downtime.changeover,60);
  assert.equal(payload.dailyRecords[1].downtimeUnverified,false);
  assert.deepEqual(payload.dailyRecords[2],before.dailyRecords[2]);
  assert.deepEqual(payload.qualityByDate,before.qualityByDate);
  assert.deepEqual(payload.thicknessByDate,before.thicknessByDate);
  assert.deepEqual(stored,before);
  assert.deepEqual(review(payload,report).changes,[]);
  assert.deepEqual(review(payload,{...report,rows:report.rows.slice(0,1)}).changes,[]);
  assert.throws(()=>review(payload,{...report,rows:report.rows.slice(1),totals:empty}),/Missing date/);
});

test("near matches and evidence of production still stop an empty overwrite",()=>{
  const blank={...input,rows:[{date,day:empty,night:empty}],totals:empty,details:{}};
  for (const change of [
    r=>r.nightRollsKg=[100], r=>r.shifts.night={...numberedShift,goodRolls:1},
    r=>r.shifts.day={...numberedShift,lossKg:4}, r=>r.productionBreakdown.totalKg=43,
    r=>r.downtime.maintenance=60, r=>r.lineSpeed=1250, r=>r.spec="450MM*0.350MM"
  ]) {
    const r=template(date);
    change(r);
    assert.throws(()=>review({dailyRecords:[r]},blank),/unexpected empty shift/);
  }
  assert.throws(()=>review({dailyRecords:[template(date)]},{...input,details:{}}),/verify daily report/);
});
