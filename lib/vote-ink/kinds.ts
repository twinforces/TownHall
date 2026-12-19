/**
 * Two digital vote kinds. Neither is a secret civic / general election.
 *
 * CouncilRollCall — identified, public, small n (a town council). Digital
 * is an accepted compromise because the votes are already public.
 *
 * CitizenOpinion — signed opinions on a measure (petitions). Not an
 * election. Do not call the tally an election result.
 */
export const VOTE_KINDS = {
  CouncilRollCall: "CouncilRollCall",
  CitizenOpinion: "CitizenOpinion",
} as const;

export type VoteKind = (typeof VOTE_KINDS)[keyof typeof VOTE_KINDS];

export const INK_CHOICES = ["YES", "NO"] as const;
export type InkChoice = (typeof INK_CHOICES)[number];

export const GENESIS_HASH = "0".repeat(64);

/** JSONL path relative to process.cwd() unless VOTE_INK_PATH is set. */
export const DEFAULT_INK_RELATIVE_PATH = "data/vote-ink/facts.jsonl";

export type VoteInkFact = {
  seq: number;
  id: string;
  kind: VoteKind;
  measureId: string;
  /** Always present. Council roll-call publishes this identity. */
  voterId: string;
  voterPublic: boolean;
  choice: InkChoice;
  /** Previous fact id for this voter+measure; recast never UPDATEs. */
  supersedes: string | null;
  recast: boolean;
  createdAt: string;
  prevHash: string;
  hash: string;
};

export function isVoteKind(value: unknown): value is VoteKind {
  return value === VOTE_KINDS.CouncilRollCall || value === VOTE_KINDS.CitizenOpinion;
}

export function isInkChoice(value: unknown): value is InkChoice {
  return value === "YES" || value === "NO";
}

export function councilMeasureId(meetingId: number | string, motionId = "main"): string {
  return `council:${meetingId}:${motionId}`;
}

export function opinionMeasureId(petitionId: number | string): string {
  return `petition:${petitionId}`;
}
