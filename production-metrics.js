(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.PetProductionMetrics = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  function numberFrom(value) {
    const number = Number(String(value ?? "").replaceAll(",", "").trim());
    return Number.isFinite(number) ? number : 0;
  }

  function normalizeFallbackOutputKg(value) {
    const number = numberFrom(value);
    return number > 0 && number < 200 ? number * 1000 : number;
  }

  function breakdownFromParts(parts = {}) {
    const goodKg = numberFrom(parts.goodKg);
    const rejectKg = numberFrom(parts.rejectKg) + numberFrom(parts.badProductKg);
    const flakesKg = numberFrom(parts.flakesKg);
    const purgingKg = numberFrom(parts.purgingKg);
    const lossKg = numberFrom(parts.lossKg);
    const componentKg = goodKg + rejectKg + flakesKg + purgingKg + lossKg;

    return {
      goodKg,
      rejectKg,
      flakesKg,
      purgingKg,
      lossKg,
      totalKg: componentKg || normalizeFallbackOutputKg(parts.outputKg)
    };
  }

  function optionalNumber(value) {
    if (value == null || String(value).trim() === "") return NaN;
    const number = Number(String(value).replaceAll(",", "").trim());
    return Number.isFinite(number) ? number : NaN;
  }

  function reconcileRecordBreakdown(parts = {}, fallbackTotalKg = 0, goodRate = 0) {
    const componentValues = {
      goodKg: optionalNumber(parts.goodKg),
      rejectKg: optionalNumber(parts.rejectKg),
      flakesKg: optionalNumber(parts.flakesKg),
      purgingKg: optionalNumber(parts.purgingKg),
      lossKg: optionalNumber(parts.lossKg)
    };
    const hasComponents = Object.values(componentValues).some(Number.isFinite);

    if (hasComponents) return breakdownFromParts(componentValues);

    const totalKg = numberFrom(fallbackTotalKg);
    const goodKg = Math.round(totalKg * numberFrom(goodRate) / 100);
    return {
      goodKg,
      rejectKg: Math.max(0, totalKg - goodKg),
      flakesKg: 0,
      purgingKg: 0,
      lossKg: 0,
      totalKg
    };
  }

  function selectProductionRecords(summaryRecords, dailyRecords) {
    return dailyRecords?.size ? dailyRecords : summaryRecords;
  }

  function isEmptyTemplate(record) {
    // Older imports read the next Excel section's row numbers as weights.
    const isCounter = s => s && s.goodKg === 1 && s.rejectKg === 2 && s.flakesKg === 3 &&
      s.purgingKg === 4 && s.lossKg === 5 && s.badProductKg === 6 && s.totalKg === 21 &&
      s.goodRolls === 0 && s.badRolls === 0;
    return isCounter(record.shifts?.day) && isCounter(record.shifts?.night) &&
      !record.dayRollsKg?.length && !record.nightRollsKg?.length &&
      record.productionBreakdown?.totalKg === 42;
  }

  function shiftStats(record, name) {
    const shift = record.shifts?.[name];
    const rolls = record[name + "RollsKg"] || [];
    const goodKg = shift ? shift.goodKg : rolls.reduce((sum, kg) => sum + numberFrom(kg), 0);
    const goodRolls = shift?.goodRolls ?? rolls.length;
    return { goodKg, goodRolls, count: goodRolls + (shift?.badRolls || 0),
      reported: Boolean(shift || rolls.length), average: goodRolls ? goodKg / goodRolls : 0 };
  }

  function sumShifts(shifts) {
    const parts = {};
    for (const field of ["goodKg","rejectKg","badProductKg","flakesKg","purgingKg","lossKg"]) {
      parts[field] = numberFrom(shifts.day?.[field]) + numberFrom(shifts.night?.[field]);
    }
    return breakdownFromParts(parts);
  }

  function validDowntime(downtime, maxMinutes = 1440) {
    const values = Object.values(downtime || {});
    return values.length > 0 && values.every(v => Number.isFinite(v) && v >= 0) &&
      values.reduce((sum, v) => sum + v, 0) <= maxMinutes;
  }

  return {
    isEmptyTemplate,
    shiftStats, sumShifts, validDowntime,
    breakdownFromParts,
    reconcileRecordBreakdown,
    selectProductionRecords
  };
});
