import type { PrismaClient } from "@prisma/client";
import type { MeasureTally } from "./tally";

/**
 * Prisma `Vote` is a denormalized cache rebuilt from ink.
 * If an admin UPDATEs or DELETEs MySQL rows, the next rebuild (or any
 * tally read) still uses ink. Never treat this table as the official tally.
 */
export async function rebuildPetitionVoteCache(
  prisma: PrismaClient,
  petitionId: number,
  tally: MeasureTally,
): Promise<void> {
  await prisma.vote.deleteMany({ where: { petitionId } });
  if (!tally.votes.length) return;
  await prisma.vote.createMany({
    data: tally.votes.map((v) => ({
      petitionId,
      userId: Number(v.voterId),
      choice: v.choice,
      createdAt: new Date(v.createdAt),
    })),
  });
}
