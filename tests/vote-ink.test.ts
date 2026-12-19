/** Vote ink: append-only opinions and public council roll-call. Run: npm run test:vote-ink */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  VOTE_KINDS,
  VoteInkStore,
  councilMeasureId,
  opinionMeasureId,
  overlayFromTally,
  publicRoll,
  tallyMeasure,
} from "../lib/vote-ink";
import { petitionOut } from "../lib/serialize";

function tmpInk(): VoteInkStore {
  const dir = mkdtempSync(join(tmpdir(), "vote-ink-"));
  return new VoteInkStore(join(dir, "facts.jsonl"));
}

test("append two citizen opinions; tally is not an election result", async () => {
  const ink = tmpInk();
  const measureId = opinionMeasureId(42);
  await ink.append({ kind: VOTE_KINDS.CitizenOpinion, measureId, voterId: "1", choice: "YES" });
  await ink.append({ kind: VOTE_KINDS.CitizenOpinion, measureId, voterId: "2", choice: "NO" });
  const tally = tallyMeasure(ink.facts(), measureId, VOTE_KINDS.CitizenOpinion);
  assert.equal(tally.kind, VOTE_KINDS.CitizenOpinion);
  assert.equal(tally.yes, 1);
  assert.equal(tally.no, 1);
  assert.equal(tally.total, 2);
  assert.equal(tally.votes.every((v) => v.voterPublic === false), true);
});

test("MySQL/cache tamper does not change the published tally", async () => {
  const ink = tmpInk();
  const measureId = opinionMeasureId(7);
  await ink.append({ kind: VOTE_KINDS.CitizenOpinion, measureId, voterId: "3", choice: "YES" });
  await ink.append({ kind: VOTE_KINDS.CitizenOpinion, measureId, voterId: "4", choice: "YES" });
  const mysqlCache = {
    id: 7,
    title: "Measure",
    description: "x",
    status: "ACTIVE",
    featured: false,
    category: null,
    categoryId: 1,
    author: null,
    authorId: 1,
    deadline: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    votes: [
      { userId: 3, choice: "NO", createdAt: new Date() },
      { userId: 4, choice: "NO", createdAt: new Date() },
      { userId: 99, choice: "YES", createdAt: new Date() },
    ],
  };
  const facts = ink.facts();
  const tally = tallyMeasure(facts, measureId, VOTE_KINDS.CitizenOpinion);
  const overlay = overlayFromTally(tally, 3, ink.firstCastAt(measureId, "3")?.toISOString() ?? null);
  const published = petitionOut(mysqlCache, 3, overlay);
  assert.equal(published.yes, 2);
  assert.equal(published.no, 0);
  assert.equal(published.total, 2);
  assert.equal(published.myVote, "YES");
  assert.notEqual(published.yes, mysqlCache.votes.filter((v) => v.choice === "YES").length);
});

test("recast appends a superseding fact; does not UPDATE the first", async () => {
  const ink = tmpInk();
  const measureId = opinionMeasureId(8);
  const first = await ink.append({
    kind: VOTE_KINDS.CitizenOpinion,
    measureId,
    voterId: "5",
    choice: "YES",
    createdAt: new Date("2026-12-18T12:00:00Z"),
  });
  const recast = await ink.append({
    kind: VOTE_KINDS.CitizenOpinion,
    measureId,
    voterId: "5",
    choice: "NO",
    createdAt: new Date("2026-12-18T12:10:00Z"),
  });
  assert.equal(first.recast, false);
  assert.equal(recast.recast, true);
  assert.equal(recast.supersedes, first.id);
  const facts = ink.facts();
  assert.equal(facts.length, 2);
  assert.equal(facts[0].choice, "YES");
  assert.equal(facts[1].choice, "NO");
  const tally = tallyMeasure(facts, measureId, VOTE_KINDS.CitizenOpinion);
  assert.equal(tally.yes, 0);
  assert.equal(tally.no, 1);
  assert.equal(tally.total, 1);
  assert.equal(ink.firstCastAt(measureId, "5")?.toISOString(), "2026-12-18T12:00:00.000Z");
});

test("council roll-call is public: voter identity is on the fact", async () => {
  const ink = tmpInk();
  const measureId = councilMeasureId(12, "minutes");
  const fact = await ink.append({
    kind: VOTE_KINDS.CouncilRollCall,
    measureId,
    voterId: "10",
    choice: "YES",
  });
  assert.equal(fact.kind, VOTE_KINDS.CouncilRollCall);
  assert.equal(fact.voterPublic, true);
  assert.equal(fact.voterId, "10");
  const tally = tallyMeasure(ink.facts(), measureId, VOTE_KINDS.CouncilRollCall);
  assert.deepEqual(publicRoll(tally), [{ voterId: "10", choice: "YES" }]);
});

test("editing a JSONL line breaks the hash chain", async () => {
  const ink = tmpInk();
  await ink.append({ kind: VOTE_KINDS.CitizenOpinion, measureId: "petition:1", voterId: "1", choice: "YES" });
  const raw = readFileSync(ink.filePath, "utf8");
  writeFileSync(ink.filePath, raw.replace('"YES"', '"NO"'));
  const check = ink.verify();
  assert.equal(check.ok, false);
  assert.match(check.ok ? "" : check.reason, /hash mismatch/);
  assert.throws(() => ink.facts(), /chain broken/);
});
