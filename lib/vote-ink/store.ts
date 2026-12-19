import { mkdirSync, existsSync, readFileSync, openSync, writeSync, fsyncSync, closeSync } from "node:fs";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";
import {
  DEFAULT_INK_RELATIVE_PATH,
  GENESIS_HASH,
  VOTE_KINDS,
  type InkChoice,
  type VoteInkFact,
  type VoteKind,
} from "./kinds";
import { hashFactBody, parseFactLine, verifyChain, type ChainCheck } from "./hash";

export type AppendInkInput = {
  kind: VoteKind;
  measureId: string;
  voterId: string;
  choice: InkChoice;
  createdAt?: Date;
};

export class VoteInkError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "VoteInkError";
  }
}

/**
 * Append-only JSONL of vote facts, hash-chained.
 * Soft-delete / recast = a new fact that supersedes; never UPDATE or DELETE.
 * A rogue MySQL admin who edits Prisma `Vote` cannot change this file.
 */
export class VoteInkStore {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(readonly filePath: string) {}

  facts(): VoteInkFact[] {
    const facts = this.readAll();
    const check = verifyChain(facts);
    if (!check.ok) {
      throw new VoteInkError(`vote ink chain broken: ${check.reason} (seq ${check.seq ?? "?"})`);
    }
    return facts;
  }

  verify(): ChainCheck {
    try {
      return verifyChain(this.readAll());
    } catch (err) {
      return { ok: false, reason: err instanceof Error ? err.message : String(err) };
    }
  }

  async append(input: AppendInkInput): Promise<VoteInkFact> {
    return this.serialized(() => this.appendSync(input));
  }

  firstCastAt(measureId: string, voterId: string): Date | null {
    const fact = this.facts().find((f) => f.measureId === measureId && f.voterId === voterId);
    return fact ? new Date(fact.createdAt) : null;
  }

  latestFor(measureId: string, voterId: string): VoteInkFact | null {
    const matches = this.facts().filter((f) => f.measureId === measureId && f.voterId === voterId);
    return matches.length ? matches[matches.length - 1] : null;
  }

  private appendSync(input: AppendInkInput): VoteInkFact {
    mkdirSync(dirname(this.filePath), { recursive: true });
    const existing = this.facts();
    const prev = this.latestForUnverified(existing, input.measureId, input.voterId);
    if (prev && prev.kind !== input.kind) {
      throw new VoteInkError("cannot change vote kind for the same voter and measure");
    }
    if (prev && prev.choice === input.choice) {
      return prev;
    }
    const last = existing[existing.length - 1];
    const createdAt = (input.createdAt ?? new Date()).toISOString();
    const voterPublic = input.kind === VOTE_KINDS.CouncilRollCall;
    const unsigned: Omit<VoteInkFact, "hash"> = {
      seq: (last?.seq ?? 0) + 1,
      id: randomUUID(),
      kind: input.kind,
      measureId: input.measureId,
      voterId: input.voterId,
      voterPublic,
      choice: input.choice,
      supersedes: prev?.id ?? null,
      recast: Boolean(prev),
      createdAt,
      prevHash: last?.hash ?? GENESIS_HASH,
    };
    const fact: VoteInkFact = { ...unsigned, hash: hashFactBody(unsigned) };
    const line = `${JSON.stringify(fact)}\n`;
    const fd = openSync(this.filePath, "a");
    try {
      writeSync(fd, line);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    return fact;
  }

  private latestForUnverified(facts: VoteInkFact[], measureId: string, voterId: string): VoteInkFact | null {
    const matches = facts.filter((f) => f.measureId === measureId && f.voterId === voterId);
    return matches.length ? matches[matches.length - 1] : null;
  }

  private readAll(): VoteInkFact[] {
    if (!existsSync(this.filePath)) return [];
    const text = readFileSync(this.filePath, "utf8");
    const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
    return lines.map(parseFactLine);
  }

  private serialized<T>(fn: () => T): Promise<T> {
    const run = this.queue.then(fn, fn);
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }
}

let defaultStore: VoteInkStore | null = null;

export function voteInkPath(): string {
  return process.env.VOTE_INK_PATH || `${process.cwd()}/${DEFAULT_INK_RELATIVE_PATH}`;
}

export function defaultVoteInk(): VoteInkStore {
  if (!defaultStore) defaultStore = new VoteInkStore(voteInkPath());
  return defaultStore;
}

/** Tests only: point the process singleton at a temp file. */
export function setDefaultVoteInkForTests(store: VoteInkStore | null): void {
  defaultStore = store;
}
