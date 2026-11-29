import { ContextType } from "diesel-core";
import { HTTPException } from "diesel-core/http-exception";
import { IAppLockService } from "@/interface/app-lock.interface";
import { User } from "@/interface/user.interface";
import { handleErrorResponse } from "@/utils/handle-error";
import { mustGet } from "@/utils/mustGet";
import { setLockEnabledSchema, setPinSchema, verifyPinSchema } from "@/zod/schema";

export class DieselAppLockController {
  private static instance: DieselAppLockController;

  private constructor(private service: IAppLockService) {}

  static getInstance(service: IAppLockService) {
    if (!DieselAppLockController.instance) {
      DieselAppLockController.instance = new DieselAppLockController(service);
    }
    return DieselAppLockController.instance;
  }

  private parse = async <T>(c: ContextType, schema: { safeParse: (v: unknown) => any }) => {
    const result = schema.safeParse(await c.body);
    if (!result.success) {
      const message = result.error.issues[0].message;
      throw new HTTPException(400, { res: c.json({ error: message }, 400) });
    }
    return result.data as T;
  };

  private fail = (c: ContextType, error: unknown): never => {
    if ((error as any)?.name === "HTTPException") throw error;
    throw new HTTPException(500, { res: handleErrorResponse(c, error) });
  };

  getStatus = async (c: ContextType) => {
    try {
      const user = mustGet<User>(c, "user");
      return c.json(await this.service.getStatus(user.id));
    } catch (error) {
      return this.fail(c, error);
    }
  };

  setPin = async (c: ContextType) => {
    try {
      const user = mustGet<User>(c, "user");
      const { pin, currentPin } = await this.parse<{ pin: string; currentPin?: string }>(
        c,
        setPinSchema,
      );
      return c.json(await this.service.setPin(user.id, pin, currentPin));
    } catch (error) {
      return this.fail(c, error);
    }
  };

  verify = async (c: ContextType) => {
    try {
      const user = mustGet<User>(c, "user");
      const { pin } = await this.parse<{ pin: string }>(c, verifyPinSchema);
      await this.service.verify(user.id, pin);
      return c.json({ ok: true });
    } catch (error) {
      return this.fail(c, error);
    }
  };

  setShouldLock = async (c: ContextType) => {
    try {
      const user = mustGet<User>(c, "user");
      const { pin, shouldLock } = await this.parse<{ pin: string; shouldLock: boolean }>(
        c,
        setLockEnabledSchema,
      );
      return c.json(await this.service.setShouldLock(user.id, pin, shouldLock));
    } catch (error) {
      return this.fail(c, error);
    }
  };
}
