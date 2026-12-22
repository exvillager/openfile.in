import { ContextType } from "diesel-core";
import { ILinkService, Link } from "../../interface/link.interface";
import { handleErrorResponse } from "../../utils/handle-error";
import {
  bulkDeleteLinkSchema,
  createLinkSchema,
  updateLinkSchema,
  uuidSchema,
} from "../../zod/schema";
import { UserWithPlan } from "../../interface/user.interface";
import { mustGet } from "../../utils/mustGet";
import { logger } from "../../utils/logger";

export default class DieselLinkController {
  private static instance: DieselLinkController;
  private linkService: ILinkService;

  constructor(linkService: ILinkService) {
    this.linkService = linkService;
  }

  static getInstance(linkService: ILinkService) {
    if (!DieselLinkController.instance) {
      DieselLinkController.instance = new DieselLinkController(linkService);
    }
    return DieselLinkController.instance;
  }

  generateLink = async (c: ContextType) => {
    try {
      const user = mustGet<UserWithPlan>(c, "user");
      const body = await c.body;
      const result = createLinkSchema.safeParse(body);
      if (!result.success) {
        const message = result.error.issues[0].message;
        return c.json({ error: message }, 400);
      }
      const apiResponse: any = await this.linkService.GenerateLinkForUpload(user, result.data);
      return c.json(apiResponse.data, apiResponse.statusCode);
    } catch (error) {
      logger.error({ err: error }, "Error generating link");
      return handleErrorResponse(c, error);
    }
  };

  getUserLinks = async (c: ContextType) => {
    try {
      const links = mustGet<any[]>(c, "userLinks");
      const pagination = mustGet<{ page: number; limit: number }>(c, "pagination");
      return c.json(
        {
          message: "Links fetched successfully",
          success: true,
          data: links,
          page: pagination.page,
          limit: pagination.limit,
        },
        200,
      );
    } catch (error) {
      logger.error({ err: error }, "Error fetching user links");
      return handleErrorResponse(c, error);
    }
  };

  validateLink = async (c: ContextType) => {
    try {
      const token = c.query.token;
      if (!token) return c.json({ error: "pls provide token" }, 404);
      await this.linkService.validateLink(token);
      return c.json({ message: "Link is valid" }, 200);
    } catch (error) {
      logger.error({ err: error }, "Error validating link");
      return handleErrorResponse(c, error);
    }
  };

  deleteLink = async (c: ContextType) => {
    try {
      const link = mustGet<Link>(c, "link");
      const userId = mustGet<string>(c, "userId");
      const apiResponse: any = await this.linkService.deleteLink(link, userId);
      return c.json(apiResponse.message, apiResponse.statusCode);
    } catch (error) {
      logger.error({ err: error }, "Error deleting link");
      return handleErrorResponse(c, error);
    }
  };

  bulkDeleteLinks = async (c: ContextType) => {
    try {
      const user = mustGet<UserWithPlan>(c, "user");
      const body = await c.body;
      const result = bulkDeleteLinkSchema.safeParse(body);
      if (!result.success) {
        const message = result.error.issues[0].message;
        return c.json({ error: message }, 400);
      }
      const apiResponse: any = await this.linkService.bulkDeleteLinks(result.data.ids, user.id);
      return c.json(apiResponse.data, apiResponse.statusCode);
    } catch (error) {
      logger.error({ err: error }, "Error bulk deleting links");
      return handleErrorResponse(c, error);
    }
  };

  updateLink = async (c: ContextType) => {
    try {
      const user = mustGet<UserWithPlan>(c, "user");
      const linkId = c.params.id;
      if (!uuidSchema.safeParse(linkId).success) {
        return c.json({ error: "Invalid link ID" }, 400);
      }

      const body = await c.body;
      const parsed = updateLinkSchema.safeParse(body);
      if (!parsed.success) {
        return c.json({ error: parsed.error.issues[0].message }, 400);
      }

      const apiResponse: any = await this.linkService.updateLink(linkId, user, parsed.data);
      return c.json(apiResponse, apiResponse.statusCode);
    } catch (error) {
      logger.error({ err: error }, "Error updating link");
      return handleErrorResponse(c, error);
    }
  };

  getLinksCount = async (c: ContextType) => {
    try {
      const user = mustGet<UserWithPlan>(c, "user");
      const apiResponse: any = await this.linkService.getLinksCount(user.id);
      return c.json(apiResponse.data, apiResponse.statusCode);
    } catch (error) {
      logger.error({ err: error }, "Error getting links count");
      return handleErrorResponse(c, error);
    }
  };
}
