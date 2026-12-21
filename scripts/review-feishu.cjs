"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { isDeepStrictEqual } = require("node:util");
const { execFileSync } = require("node:child_process");
const { isEmptyTemplate, shiftStats, sumShifts, validDowntime } = require("../production-metrics.js");

const fields = ["goodKg","rejectKg","badProductKg","flakesKg","purgingKg","lossKg","totalKg","goodRolls","badRolls"];
const categories = ["changeover","production","equipment","maintenance"];
const productionDate = timestamp => new Date(timestamp).toISOString().slice(0,10); // MYT 08:00 = 00:00 UTC
function check(ok, message) {
  if (!ok) throw new Error(message);
}

function readWeights(row, label) {
  const values = {};
  for (const key of fields) {
    const value = row?.[key];
    check(Number.isSafeInteger(value) && value >= 0, label + ": invalid " + key);
    values[key] = value;
  }
  check(sumShifts({day:values}).totalKg === values.totalKg, label + ": total mismatch");
  check(!values.goodKg || values.goodRolls > 0, label + ": missing roll count");
  return values;
}

// Keep the original rows in the payload. Ignore counters only when there is
// no independent evidence of production or a recorded stop.
function isPlaceholder(record) {
  return isEmptyTemplate(record) && !record.spec && record.lineSpeed == null &&
    [record,record.shifts.day,record.shifts.night].every(r =>
      Object.values(r.downtime || {}).every(value => value === 0));
}

function review(base, input) {
  const { month, rows, totals, details = {} } = input;
  check(/^\d{4}-(0[1-9]|1[0-2])$/.test(month) && rows?.length, "Expected a populated month");
  const expected = readWeights(totals, "month");
  const sums = Object.fromEntries(fields.map(k => [k,0]));
  const records = new Map(base.dailyRecords.map(r => [r.date,r]));
  check(records.size === base.dailyRecords.length,"Duplicate stored date");
  const seen = new Set(), warnings = [], changes = [];
  for (const {date, day, night} of rows) {
    check(date.startsWith(month+"-") && productionDate(date) === date && !seen.has(date), "Invalid or duplicate date " + date);
    seen.add(date);
    const old = records.get(date);
    const placeholder = old && isPlaceholder(old);
    const shifts = {};
    for (const key of ["day","night"]) {
      const label = date + " " + key;
      const values = readWeights(key === "day" ? day : night, label);
      const detail = details[date]?.[key];
      const prior = shiftStats(old || {},key);
      if (!values.totalKg && !detail?.confirmedStop) {
        check((placeholder || !prior.reported) && !values.goodRolls && !values.badRolls, label + ": unexpected empty shift");
        shifts[key] = null;
        continue;
      }
      for (const field of fields) sums[field] += values[field];
      shifts[key] = values;
    }
    if (!shifts.day && !shifts.night) {
      check(!old || placeholder, date + ": missing production");
      continue;
    }
    const parts = sumShifts(shifts);
    const same = old && ["day","night"].every(key => {
      const prior = shiftStats(old,key), next = shifts[key];
      return next ? prior.reported && prior.goodKg === next.goodKg &&
        prior.count === next.goodRolls + next.badRolls &&
        (!old.shifts || fields.every(f => old.shifts[key]?.[f] === next[f])) : !prior.reported;
    }) && Object.entries(parts).every(([k,v]) => v === old.productionBreakdown?.[k]) && validDowntime(old.downtime);
    if (!details[date] && same) continue;
    if (old && !old.shifts && (!shifts.day || !shifts.night)) {
      throw new Error(date + ": verify both shifts before replacing legacy production");
    }
    const downtime = Object.fromEntries(categories.map(k => [k,0]));
    let last;
    for (const key of ["day","night"]) {
      const shift = shifts[key];
      if (!shift) continue;
      const detail = details[date]?.[key];
      const label = date + " " + key;
      check(detail && detail.goodKg === shift.goodKg && detail.totalKg === shift.totalKg, label + ": verify daily report");
      const h = detail.hours;
      check(Array.isArray(h) && h.length === 4 && h.every(v => Number.isFinite(v) && v >= 0) &&
        h.reduce((s,v)=>s+v,0) <= 12, label + ": invalid downtime");
      if (!shift.totalKg) check(h.reduce((s,v)=>s+v,0) === 12, label + ": unconfirmed shutdown");
      shift.downtime = {};
      categories.forEach((type,i) => {
        shift.downtime[type] = Math.round(h[i]*60);
        downtime[type] += shift.downtime[type];
      });
      if (detail.hourlyConflict) warnings.push(label + ": hourly sheet differs, using verified daily hours");
      last = detail;
    }
    const next = { ...old, date, shifts, downtime, productionBreakdown:parts,
      dayRollsKg:[], nightRollsKg:[], goodRate:parts.totalKg ? parts.goodKg*100/parts.totalKg : 0,
      scrapRate:parts.totalKg ? (parts.totalKg-parts.goodKg)*100/parts.totalKg : 0,
      targetOutput:old?.targetOutput || 28, dayTarget:old?.dayTarget || 14, nightTarget:old?.nightTarget || 14,
      customer:old?.customer || "", orderNo:old?.orderNo || "", traction:old?.traction || "",
      lineName:old?.lineName || "PET-A01",runState:old?.runState || "",batchStatus:old?.batchStatus || "",
      width:old?.width || "",thickness:old?.thickness || "" };
    if (next.downtimeUnverified) next.downtimeUnverified = false;
    next.progress = Math.min(100,parts.goodKg / (10 * next.targetOutput));
    next.spec = typeof last.spec === "string" && last.spec.trim() ? last.spec.trim() : old?.spec || "";
    next.lineSpeed = Number.isFinite(last.lineSpeed) && last.lineSpeed >= 0 ? last.lineSpeed : old?.lineSpeed ?? null;
    next.needsReview = !last.spec?.trim() || !Number.isFinite(last.lineSpeed) || last.lineSpeed < 0;
    if (next.needsReview) warnings.push(date + ": check speed or spec");
    if (!isDeepStrictEqual(next,old)) {
      records.set(date,next);
      changes.push(date);
    }
  }
  for (const key of fields) check(sums[key] === expected[key], "Month mismatch: " + key);
  const reported = [...records.values()].filter(r => !isPlaceholder(r));
  const monthRecords = reported.filter(r => r.date.startsWith(month + "-"));
  for (const {date} of monthRecords) check(seen.has(date), "Missing date: " + date);
  check(monthRecords.length, "No data");
  if (!changes.length) return {payload:base,warnings,changes};
  const dailyRecords = [...records.values()].sort((a,b)=>a.date.localeCompare(b.date));
  const payload = { ...base, dailyRecords, selectedDate:reported.map(r=>r.date).sort().at(-1),
    source:"飞书日报 / Feishu", syncedAt:new Date().toISOString() };
  return {payload, warnings, changes};
}

function checkBase(expected, current) {
  check(expected && expected === current, "Dashboard changed; refresh and review again");
}

// Never replace the reviewed base. Only create a private candidate from that exact version.
if (require.main === module) {
  const [basePath, inputPath, outputPath] = process.argv.slice(2);
  check(basePath && inputPath, "Usage: node scripts/review-feishu.cjs dashboard-data.json private-input.json [private-output.json]");
  const input = JSON.parse(fs.readFileSync(inputPath));
  const blob = execFileSync("git", ["hash-object", "--", basePath], {encoding:"utf8"}).trim();
  if (outputPath || input.baseSha) checkBase(input.baseSha, blob);
  const result = review(JSON.parse(fs.readFileSync(basePath)), input);
  console.log(JSON.stringify({changes:result.changes,warnings:result.warnings,selectedDate:result.payload.selectedDate}));
  if (outputPath && result.changes.length) {
    checkBase(blob, execFileSync("git", ["rev-parse", "origin/main:dashboard-data.json"], {encoding:"utf8"}).trim());
    check(!result.changes.some(date => result.payload.dailyRecords.find(r=>r.date===date).needsReview), "Missing spec or speed");
    const relative = path.relative(path.resolve(__dirname,".."),path.resolve(outputPath));
    check(relative.startsWith(".."+path.sep) || path.isAbsolute(relative), "Use a private output outside the repository");
    fs.writeFileSync(outputPath,JSON.stringify(result.payload,null,2)+"\n",{flag:"wx",mode:0o600});
  }
}
module.exports = { review, productionDate, checkBase };
