import { prisma } from "@/lib/prisma";
import { rateLimitIp } from "@/lib/rate-limit";
import { handle, json, readBody, str, idParam, ApiError } from "@/lib/api";
import { requireActiveUser, assertNotMaintenance } from "@/lib/auth";
import { isVotingOpen, votingClosesAt } from "@/lib/voting";
import {
  VOTE_KINDS,
  defaultVoteInk,
  firstCastIso,
  opinionMeasureId,
  tallyMeasure,
} from "@/lib/vote-ink";
import { rebuildPetitionVoteCache } from "@/lib/vote-ink/cache";

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireActiveUser(req);
  rateLimitIp(req, "petition-vote", 120, 60 * 60_000, String(me.id)); // 401 unauthenticated, 403 suspended
  await assertNotMaintenance(me);
  const id = idParam((await ctx.params).id);
  const choice = str((await readBody(req)).choice).toUpperCase();
  if (choice !== "YES" && choice !== "NO") throw new ApiError(400, 'choice must be "YES" or "NO"');
  const petition = await prisma.petition.findUnique({ where: { id }, include: { category: true } });
  if (!petition) throw new ApiError(404, "Petition not found");
  if (!petition.category.enabled) throw new ApiError(409, "Voting is closed for this category");
  if (petition.status !== "ACTIVE" && petition.status !== "APPROVED") {
    throw new ApiError(409, "Voting is not open on this petition");
  }
  // CitizenOpinion: append-only ink. Recast is a new fact that
  // supersedes; Prisma Vote is rebuilt as cache and is not authority.
  const ink = defaultVoteInk();
  const measureId = opinionMeasureId(id);
  const voterId = String(me.id);
  const first = ink.firstCastAt(measureId, voterId);
  if (first && !isVotingOpen(petition, first)) {
    throw new ApiError(409, "Voting is CLOSED for you: your countdown ended, so your vote can no longer be changed.");
  }
  await ink.append({
    kind: VOTE_KINDS.CitizenOpinion,
    measureId,
    voterId,
    choice: choice as "YES" | "NO",
  });
  const facts = ink.facts();
  const tally = tallyMeasure(facts, measureId, VOTE_KINDS.CitizenOpinion);
  try {
    await rebuildPetitionVoteCache(prisma, id, tally);
  } catch (err) {
    console.error("vote cache rebuild failed; ink remains source of truth", err);
  }
  const myVoteAt = firstCastIso(facts, measureId, voterId);
  return json({
    yes: tally.yes,
    no: tally.no,
    total: tally.total,
    myVote: choice,
    myVoteAt,
    voteKind: VOTE_KINDS.CitizenOpinion,
    voteStatus: "COMPLETE",
    votingOpen: true,
    votingClosesAt: votingClosesAt(petition, myVoteAt)?.toISOString() ?? null,
  });
});
