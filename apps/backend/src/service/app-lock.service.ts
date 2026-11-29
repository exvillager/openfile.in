import { IAppLockRepo, IAppLockService, LockStatus } from "@/interface/app-lock.interface";
import { ApiError } from "@/utils/apiError";
import { enforceRateLimit } from "@/utils/rate-limit";
import { APP_LOCK_RATE_LIMIT, APP_LOCK_RATE_WINDOW } from "../../constant";

/**
 * Optional app PIN, checked by the client on app open. The PIN is stored only as a bcrypt hash.
 * Every PIN check is rate-limited per user, so the short numeric PIN can't be brute-forced
 * through the API. Wrong PIN = 403 (not 401, which the client treats as "session expired").
 * There is no reset/forgot flow on purpose.
 */
export class AppLockService implements IAppLockService {
  private static instance: AppLockService;

  private constructor(private repo: IAppLockRepo) {}

  static getInstance(repo: IAppLockRepo) {
    if (!AppLockService.instance) AppLockService.instance = new AppLockService(repo);
    return AppLockService.instance;
  }

  getStatus = async (userId: string): Promise<LockStatus> => {
    const lock = await this.repo.findByUserId(userId);
    return { hasPin: !!lock, shouldLock: !!lock?.shouldLock };
  };

  setPin = async (userId: string, pin: string, currentPin?: string): Promise<LockStatus> => {
    const existing = await this.repo.findByUserId(userId);
    if (existing) {
      if (!currentPin) throw new ApiError("Current PIN is required to change it", 400);
      await this.checkPin(userId, existing.pinHash, currentPin);
    }
    const pinHash = await Bun.password.hash(pin, { algorithm: "bcrypt", cost: 10 });
    const saved = await this.repo.upsertPin(userId, pinHash, existing?.shouldLock ?? true);
    return { hasPin: true, shouldLock: !!saved?.shouldLock };
  };

  verify = async (userId: string, pin: string): Promise<void> => {
    const existing = await this.repo.findByUserId(userId);
    if (!existing) throw new ApiError("No PIN set", 404);
    await this.checkPin(userId, existing.pinHash, pin);
  };

  setShouldLock = async (userId: string, pin: string, shouldLock: boolean) => {
    const existing = await this.repo.findByUserId(userId);
    if (!existing) throw new ApiError("No PIN set", 404);
    await this.checkPin(userId, existing.pinHash, pin);
    const saved = await this.repo.setShouldLock(userId, shouldLock);
    return { hasPin: true, shouldLock: !!saved?.shouldLock };
  };

  private checkPin = async (userId: string, pinHash: string, pin: string) => {
    await enforceRateLimit(
      `applock:rate:user:${userId}`,
      APP_LOCK_RATE_LIMIT,
      APP_LOCK_RATE_WINDOW,
    );
    const ok = await Bun.password.verify(pin, pinHash);
    if (!ok) throw new ApiError("Wrong PIN", 403);
  };
}
