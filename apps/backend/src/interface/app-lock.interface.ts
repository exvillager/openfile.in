export interface AppLock {
  id: string;
  userId: string;
  pinHash: string;
  shouldLock: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface IAppLockRepo {
  findByUserId(userId: string): Promise<AppLock | null>;
  /** Creates the row or replaces the PIN hash. */
  upsertPin(userId: string, pinHash: string, shouldLock: boolean): Promise<AppLock | null>;
  setShouldLock(userId: string, shouldLock: boolean): Promise<AppLock | null>;
}

export interface LockStatus {
  hasPin: boolean;
  shouldLock: boolean;
}

export interface IAppLockService {
  getStatus(userId: string): Promise<LockStatus>;
  setPin(userId: string, pin: string, currentPin?: string): Promise<LockStatus>;
  verify(userId: string, pin: string): Promise<void>;
  setShouldLock(userId: string, pin: string, shouldLock: boolean): Promise<LockStatus>;
}
