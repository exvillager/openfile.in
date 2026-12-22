import { Diesel } from "diesel-core";
import { diesel_link_controller, dieselMiddleware } from "@/container";

export const diesel_link_router = new Diesel();

diesel_link_router
  .get("/", dieselMiddleware.fetchUserLinks, diesel_link_controller.getUserLinks)
  .get("/count", dieselMiddleware.fetchUser, diesel_link_controller.getLinksCount)
  .get("/validate", diesel_link_controller.validateLink)
  .post("/", dieselMiddleware.authJwt, diesel_link_controller.generateLink)
  .post("/bulk-delete", dieselMiddleware.authJwt, diesel_link_controller.bulkDeleteLinks)
  .put("/:id", dieselMiddleware.authJwt, diesel_link_controller.updateLink)
  .delete("/:id", dieselMiddleware.fetchLinkWithUser, diesel_link_controller.deleteLink);
