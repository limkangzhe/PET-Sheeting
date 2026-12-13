# PET Light TV & Feishu Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 浅色电视看板，用户说“更新”后从本机已登录飞书读取所需日报，不必每日下载上传。
**Architecture:** Keep the static site and local import controls. Share shift reconciliation between a local review CLI and the page. Publish code separately from any reviewed report.
**Tech Stack:** HTML, CSS, classic JavaScript, Node built-ins, local PDF.js, Lucide.
**Spec:** docs/superpowers/specs/2026-12-13-feishu-tv-design.md

## Global Constraints

55 英寸 1920×1080；中英双语；浅灰蓝 #edf3f6、白面板、深字 #122638。马来西亚 08:00、20:00 换班，夜班归开始日。保留所有原有人工、文件及同步入口。No private inputs, links or credentials in Git. Only publish reviewed data after consent.

## Review Focus

1. A stale single shift cannot replace two shifts.
2. Reject includes both reject columns, never crushed rework.
3. Duplicate shift labels cannot erase rolls, even if the daily total matches.
4. Implausible hours and missing inspection data cannot look current.
5. A concurrent update must not revert posted data or quality maps.

---

### Task 1: Production and Feishu checks

**Files:** production-metrics.js, scripts/review-feishu.cjs, tests/feishu.test.cjs, AGENTS.md
**Interfaces:** `review(base, input)` returns `{payload, warnings, changes}` keyed by production day, with per-shift kg and counts. CLI reads two local paths, writes a private candidate only when requested.

- [ ] Add tests: `assert.equal(rejectKg, 200 + 17)`, `assert.deepEqual(review(payload,input).changes, [])`; exercise missing second shift, empty rows, midnight, legacy records, month change, invalid totals/hours and unchanged quality maps.
- [ ] Run `node --test tests/feishu.test.cjs` and verify missing implementation.
- [ ] Implement allowlisted inputs, full month comparison and date-keyed merge. Document visible-cell workflow, local review, version guard and consent in AGENTS.md.
- [ ] Run same test and compare with latest authorized local rows. Expect exact kg reconciliation or an actionable stop.
- [ ] Commit only these files.

### Task 2: Light production and quality dashboard

**Files:** index.html, tv.css, tv.js, local icons and license, tests/index-structure.test.cjs, tests/production-metrics.test.cjs.
**Interfaces:** Use existing dailyRecords, per-shift data from task 1, qualityByDate, thicknessByDate. Keep existing element IDs for controls, slots and dialogs.

- [ ] Test the six KPIs, four-column layout, pending status, two-decimal monthly rates, invalid downtime, image contain and explicit dated history. Replace outdated layout assertions only.
- [ ] Run `node --test tests/*.test.cjs`; confirm expected failures.
- [ ] Implement approved theme and responsive layout, target and Pareto charts, per-shift roll summaries, date navigation, tools menu and full image viewer. Fix XLSX reject row and shift reconciliation; protect newer data.
- [ ] Run all tests and check browser at 1920×1080 and narrow width: no overlaps, no default TV scroll, readable chart, date/quality switches, zoom, import dialog and layout reset.
- [ ] Commit UI and tests without production data.

### Task 3: Release verification

**Files:** tests/feishu.test.cjs, scripts/review-feishu.cjs, release checks against GitHub main.
**Interfaces:** Compare SHA of reviewed base with current dashboard before action.

- [ ] Test stale version rejection: `assert.throws(() => checkBase('old','new'), /changed/)`.
- [ ] Verify failure, add version check, rerun full suite.
- [ ] Compare changed paths, stage only reviewed code; check independent device pulls and verify deployed page. Keep Feishu input and candidate private; publishing data is a separate consent gate.
