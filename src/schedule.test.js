import { test } from "node:test"; import assert from "node:assert/strict";
import { niceStep, strikesFor, roundOf, fairYes, multiple } from "../public/schedule.js";
test("nice steps", () => { assert.equal(niceStep(180), 200); assert.equal(niceStep(900), 1000); assert.equal(niceStep(0.06), 0.1); });
test("hourly strike is a round number near mark", () => { const [k] = strikesFor("hourly", "BTC", 91234); assert.equal(k % 200, 0); assert.ok(Math.abs(k - 91234) <= 100); });
test("daily crypto has 3 strikes, stocks 1", () => { assert.equal(strikesFor("daily", "ETH", 3012).length, 3); assert.equal(strikesFor("daily", "xyz:NVDA", 155).length, 1); });
test("round boundaries", () => { const r = roundOf("hourly", Date.UTC(2026, 11, 2, 14, 37)); assert.equal(r.start, Date.UTC(2026, 11, 2, 14)); assert.equal(r.lock, Date.UTC(2026, 11, 2, 14, 50)); });
test("fair odds", () => { assert.ok(Math.abs(fairYes(100, 100, 0.6, 3600e3) - 0.5) < 0.01); assert.ok(fairYes(101, 100, 0.6, 3600e3) > 0.8); });
test("parimutuel multiple", () => { assert.equal(multiple(3, 2, true), 1 + 1.96 / 3); assert.equal(multiple(0, 2, true), null); });
