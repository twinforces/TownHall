import { prisma } from "@/lib/prisma";
import { rateLimitIp } from "@/lib/rate-limit";
import { handle, json, readBody, str, idParam, ApiError } from "@/lib/api";
import { requireActiveUser, assertNotMaintenance } from "@/lib/auth";
import { isVotingOpen } from "@/lib/voting";
import {
  VOTE_KINDS,
  councilMeasureId,
  defaultVoteInk,
  firstCastIso,
  publicRoll,
  tallyMeasure,
} from "@/lib/vote-ink";

/**
 * Council roll-call: identified, public, small-n votes on a meeting motion.
 * Digital is an accepted compromise because the votes are already public.
 * Not a secret civic election. JSON only. Ink is the source of truth.
 */
function motionFrom(body: Record<string, unknown> | URLSearchParams): string {
  const raw = body instanceof URLSearchParams ? body.get("motionId") : body.motionId;
  const motionId = str(raw || "main");
  return motionId || "main";
}

export const GET = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const id = idParam((await ctx.params).id);
  const meeting = await prisma.meeting.findUnique({ where: { id } });
  if (!meeting) throw new ApiError(404, "Meeting not found");
  const motionId = motionFrom(new URL(req.url).searchParams);
  const measureId = councilMeasureId(id, motionId);
  const tally = tallyMeasure(defaultVoteInk().facts(), measureId, VOTE_KINDS.CouncilRollCall);
  return json({
    voteKind: VOTE_KINDS.CouncilRollCall,
    meetingId: id,
    motionId,
    measureId,
    yes: tally.yes,
    no: tally.no,
    total: tally.total,
    roll: publicRoll(tally),
  });
});

export const POST = handle(async (req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const me = await requireActiveUser(req);
  rateLimitIp(req, "council-roll-call", 120, 60 * 60_000, String(me.id));
  await assertNotMaintenance(me);
  const id = idParam((await ctx.params).id);
  const body = await readBody(req);
  const choice = str(body.choice).toUpperCase();
  if (choice !== "YES" && choice !== "NO") throw new ApiError(400, 'choice must be "YES" or "NO"');
  const motionId = motionFrom(body);
  const meeting = await prisma.meeting.findUnique({ where: { id } });
  if (!meeting) throw new ApiError(404, "Meeting not found");
  if (meeting.status === "CANCELLED") throw new ApiError(409, "This meeting has been cancelled");
  const ink = defaultVoteInk();
  const measureId = councilMeasureId(id, motionId);
  const voterId = String(me.id);
  const first = ink.firstCastAt(measureId, voterId);
  const petitionLike = { status: "ACTIVE" as const, votingWindowMinutes: 60 };
  if (first && !isVotingOpen(petitionLike, first)) {
    throw new ApiError(409, "Roll-call is CLOSED for you: your recast window ended.");
  }
  const fact = await ink.append({
    kind: VOTE_KINDS.CouncilRollCall,
    measureId,
    voterId,
    choice: choice as "YES" | "NO",
  });
  const tally = tallyMeasure(ink.facts(), measureId, VOTE_KINDS.CouncilRollCall);
  return json({
    voteKind: VOTE_KINDS.CouncilRollCall,
    meetingId: id,
    motionId,
    measureId,
    yes: tally.yes,
    no: tally.no,
    total: tally.total,
    myVote: choice,
    myVoteAt: firstCastIso(ink.facts(), measureId, voterId),
    voterId: fact.voterId,
    voterPublic: fact.voterPublic,
    recast: fact.recast,
    roll: publicRoll(tally),
  });
});
