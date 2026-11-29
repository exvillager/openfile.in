import { eq } from "drizzle-orm";
import { appLocks } from "@/db/schema";
import { AppLock, IAppLockRepo } from "@/interface/app-lock.interface";
import { DrizzleClient } from "./user.drizzle";

export class AppLockRepositoryDrizzle implements IAppLockRepo {
  private static instance: AppLockRepositoryDrizzle;
  private client: DrizzleClient;

  private constructor(client: DrizzleClient) {
    this.client = client;
  }

  static getInstance(client: DrizzleClient) {
    if (!AppLockRepositoryDrizzle.instance) {
      AppLockRepositoryDrizzle.instance = new AppLockRepositoryDrizzle(client);
    }
    return AppLockRepositoryDrizzle.instance;
  }

  findByUserId = async (userId: string): Promise<AppLock | null> => {
    const rows = await this.client
      .select()
      .from(appLocks)
      .where(eq(appLocks.userId, userId))
      .limit(1);
    return rows[0] ?? null;
  };

  upsertPin = async (userId: string, pinHash: string, shouldLock: boolean) => {
    const rows = await this.client
      .insert(appLocks)
      .values({ userId, pinHash, shouldLock })
      .onConflictDoUpdate({
        target: appLocks.userId,
        set: { pinHash, shouldLock, updatedAt: new Date() },
      })
      .returning();
    return rows[0] ?? null;
  };

  setShouldLock = async (userId: string, shouldLock: boolean) => {
    const rows = await this.client
      .update(appLocks)
      .set({ shouldLock, updatedAt: new Date() })
      .where(eq(appLocks.userId, userId))
      .returning();
    return rows[0] ?? null;
  };
}
