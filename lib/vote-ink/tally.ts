import { opinionMeasureId, VOTE_KINDS, type InkChoice, type VoteInkFact, type VoteKind } from "./kinds";

export type EffectiveVote = {
  voterId: string;
  voterPublic: boolean;
  choice: InkChoice;
  factId: string;
  kind: VoteKind;
  createdAt: string;
  recast: boolean;
};

export type MeasureTally = {
  measureId: string;
  kind: VoteKind | null;
  hasFacts: boolean;
  yes: number;
  no: number;
  total: number;
  /** Latest fact per voter. Recasts supersede; earlier facts stay in the log. */
  votes: EffectiveVote[];
};

/**
 * Published tally from ink. Prisma `Vote` is not consulted.
 * Recast: the highest-seq fact for each voter wins.
 */
export function tallyMeasure(facts: VoteInkFact[], measureId: string, kind?: VoteKind): MeasureTally {
  const relevant = facts.filter((f) => {
    if (f.measureId !== measureId) return false;
    if (kind && f.kind !== kind) return false;
    return true;
  });
  const latest = new Map<string, VoteInkFact>();
  for (const fact of relevant) latest.set(fact.voterId, fact);
  const votes: EffectiveVote[] = [...latest.values()].map((f) => ({
    voterId: f.voterId,
    voterPublic: f.voterPublic,
    choice: f.choice,
    factId: f.id,
    kind: f.kind,
    createdAt: f.createdAt,
    recast: f.recast,
  }));
  const yes = votes.filter((v) => v.choice === "YES").length;
  const no = votes.filter((v) => v.choice === "NO").length;
  return {
    measureId,
    kind: votes[0]?.kind ?? kind ?? null,
    hasFacts: relevant.length > 0,
    yes,
    no,
    total: yes + no,
    votes,
  };
}

export type InkOverlay = {
  yes: number;
  no: number;
  total: number;
  myVote: InkChoice | null;
  myVoteAt: string | null;
};

/**
 * Overlay for petition JSON. Ink wins over a tampered MySQL cache.
 * `firstCastAt` is the member's first ink fact (recast window origin), not the recast.
 */
export function overlayFromTally(
  tally: MeasureTally,
  userId?: number | string | null,
  firstCastAt?: string | null,
): InkOverlay {
  const mine = userId == null ? undefined : tally.votes.find((v) => v.voterId === String(userId));
  return {
    yes: tally.yes,
    no: tally.no,
    total: tally.total,
    myVote: mine?.choice ?? null,
    myVoteAt: mine ? (firstCastAt ?? mine.createdAt) : null,
  };
}

export function firstCastIso(facts: VoteInkFact[], measureId: string, voterId: string): string | null {
  const fact = facts.find((f) => f.measureId === measureId && f.voterId === voterId);
  return fact?.createdAt ?? null;
}

export function citizenOpinionOverlay(
  facts: VoteInkFact[],
  petitionId: number | string,
  userId?: number | string | null,
): InkOverlay | undefined {
  const measureId = opinionMeasureId(petitionId);
  const tally = tallyMeasure(facts, measureId, VOTE_KINDS.CitizenOpinion);
  if (!tally.hasFacts) return undefined;
  const voter = userId == null ? null : String(userId);
  return overlayFromTally(tally, voter, voter ? firstCastIso(facts, measureId, voter) : null);
}

export function publicRoll(tally: MeasureTally): { voterId: string; choice: InkChoice }[] {
  if (tally.kind !== VOTE_KINDS.CouncilRollCall) {
    return [];
  }
  return tally.votes
    .filter((v) => v.voterPublic)
    .map((v) => ({ voterId: v.voterId, choice: v.choice }));
}
