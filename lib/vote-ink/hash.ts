import { createHash } from "node:crypto";
import { GENESIS_HASH, isInkChoice, isVoteKind, type VoteInkFact } from "./kinds";

/** Payload hashed into the chain (hash field omitted). Key order is fixed. */
export function canonicalFactBody(fact: Omit<VoteInkFact, "hash">): string {
  return JSON.stringify({
    seq: fact.seq,
    id: fact.id,
    kind: fact.kind,
    measureId: fact.measureId,
    voterId: fact.voterId,
    voterPublic: fact.voterPublic,
    choice: fact.choice,
    supersedes: fact.supersedes,
    recast: fact.recast,
    createdAt: fact.createdAt,
    prevHash: fact.prevHash,
  });
}

export function hashFactBody(fact: Omit<VoteInkFact, "hash">): string {
  return createHash("sha256").update(canonicalFactBody(fact)).digest("hex");
}

export function parseFactLine(line: string): VoteInkFact {
  const raw = JSON.parse(line) as VoteInkFact;
  if (typeof raw.seq !== "number" || raw.seq < 1) throw new Error("ink fact seq invalid");
  if (typeof raw.id !== "string" || !raw.id) throw new Error("ink fact id invalid");
  if (!isVoteKind(raw.kind)) throw new Error("ink fact kind invalid");
  if (typeof raw.measureId !== "string" || !raw.measureId) throw new Error("ink fact measureId invalid");
  if (typeof raw.voterId !== "string" || !raw.voterId) throw new Error("ink fact voterId invalid");
  if (typeof raw.voterPublic !== "boolean") throw new Error("ink fact voterPublic invalid");
  if (!isInkChoice(raw.choice)) throw new Error("ink fact choice invalid");
  if (raw.supersedes !== null && typeof raw.supersedes !== "string") throw new Error("ink fact supersedes invalid");
  if (typeof raw.recast !== "boolean") throw new Error("ink fact recast invalid");
  if (typeof raw.createdAt !== "string" || Number.isNaN(Date.parse(raw.createdAt))) {
    throw new Error("ink fact createdAt invalid");
  }
  if (typeof raw.prevHash !== "string" || raw.prevHash.length !== 64) throw new Error("ink fact prevHash invalid");
  if (typeof raw.hash !== "string" || raw.hash.length !== 64) throw new Error("ink fact hash invalid");
  return raw;
}

export type ChainCheck = { ok: true } | { ok: false; reason: string; seq?: number };

export function verifyChain(facts: VoteInkFact[]): ChainCheck {
  let prevHash = GENESIS_HASH;
  let prevSeq = 0;
  for (const fact of facts) {
    if (fact.seq !== prevSeq + 1) {
      return { ok: false, reason: "seq gap or reorder", seq: fact.seq };
    }
    if (fact.prevHash !== prevHash) {
      return { ok: false, reason: "prevHash mismatch", seq: fact.seq };
    }
    const expected = hashFactBody(fact);
    if (fact.hash !== expected) {
      return { ok: false, reason: "hash mismatch (edited fact)", seq: fact.seq };
    }
    prevHash = fact.hash;
    prevSeq = fact.seq;
  }
  return { ok: true };
}
