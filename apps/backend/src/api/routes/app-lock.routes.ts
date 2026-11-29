import { Diesel } from "diesel-core";
import { logger } from "diesel-core/logger";
import { dieselAppLockController, dieselMiddleware } from "@/container";

export const diesel_app_lock_router = new Diesel();
diesel_app_lock_router.useLogger(logger);

// No reset/forgot route on purpose: the owner resets a PIN directly in the DB.
diesel_app_lock_router
  .get("/", dieselMiddleware.authJwt, dieselAppLockController.getStatus)
  .post("/pin", dieselMiddleware.authJwt, dieselAppLockController.setPin)
  .post("/verify", dieselMiddleware.authJwt, dieselAppLockController.verify)
  .post("/enabled", dieselMiddleware.authJwt, dieselAppLockController.setShouldLock);
