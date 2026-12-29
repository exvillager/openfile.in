import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  ilike,
  inArray,
  isNull,
  lt,
  ne,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import { uuidv7 } from "uuidv7";
import { FileListOptions, ILinkRepo } from "@/interface/link.interface";
import { files, links, users } from "@/db/schema";
import { ONE_DAY } from "@/service/link.service";
import { DrizzleClient } from "./user.drizzle";
import { logger } from "@/utils/logger";

export class LinkRepositoryDrizzle implements ILinkRepo {
  private static instance: LinkRepositoryDrizzle;
  private client: DrizzleClient;

  constructor(client: DrizzleClient) {
    this.client = client;
  }

  static getInstance(client: DrizzleClient) {
    if (!LinkRepositoryDrizzle.instance) {
      LinkRepositoryDrizzle.instance = new LinkRepositoryDrizzle(client);
    }
    return LinkRepositoryDrizzle.instance;
  }

  async FindLinkWithTokenIvAndKey(token: string) {
    const result = await this.client.select().from(links).where(eq(links.token, token)).limit(1);
    return result[0] ?? null;
  }

  async FindUserLinksCount(userId: string) {
    const result = this.client.$count(links, eq(links.userId, userId));

    return result ?? null;
  }

  async createLink({
    finalMaxUploads,
    token,
    expireAfterFirstUpload,
    finalExpiration,
    name,
    userId,
    shouldResetLinkCountExpiration,
    now,
    linkCountexpireAt,
  }: {
    finalMaxUploads: number;
    token: string;
    finalExpiration: Date | string;
    userId: string;
    name: string;
    expireAfterFirstUpload: boolean;
    shouldResetLinkCountExpiration: boolean;
    now: Date;
    linkCountexpireAt: Date;
  }): ReturnType<ILinkRepo["createLink"]> {
    const [createdLink] = await this.client
      .insert(links)
      .values({
        id: uuidv7(),
        maxUploads: finalMaxUploads,
        token,
        uploadCount: 0,
        expiresAt: finalExpiration as any,
        userId: userId,
        name: name,
        expireAfterFirstUpload: expireAfterFirstUpload || false,
        createdAt: new Date(now.getTime()),
        updatedAt: new Date(now.getTime()),
      })
      .returning();

    if (!createdLink) {
      logger.error({ userId }, "Failed to generate link");
      return [null, null];
    }

    const [updatedUser] = await this.client
      .update(users)
      .set({
        linkCount: shouldResetLinkCountExpiration ? 1 : sql`${users.linkCount}+1`,
        linkCountExpireAt: shouldResetLinkCountExpiration
          ? new Date(now.getTime() + ONE_DAY)
          : linkCountexpireAt,
      })
      .where(eq(users.id, userId))
      .returning();
    if (!updatedUser) {
      logger.error({ userId, linkId: createdLink.id }, "Failed to update user link count");
      return [createdLink, null];
    }

    return [createdLink, updatedUser];
  }

  async deleteLink(linkId: string, userId: string) {
    const result = await this.client
      .delete(links)
      .where(and(eq(links.id, linkId), eq(links.userId, userId)))
      .returning();
    return result[0] ?? null;
  }

  async delete_link_by_id(id: string) {
    const result = await this.client.delete(links).where(eq(links.id, id)).returning();
    return result[0] ?? null;
  }

  async expired_link_count() {
    const result = await this.client
      .select({ count: count() })
      .from(links)
      .where(lt(links.expiresAt, new Date()));

    return result[0]?.count ?? 0;
  }

  async findFilesForLink(linkId: string, userId: string) {
    const result = await this.client
      .select()
      .from(files)
      .where(and(eq(files.uploadLinkId, linkId), eq(files.userId, userId)));

    return result;
  }

  async findLinkByIdAndUser(linkId: string, userId: string) {
    const result = await this.client.query.links.findFirst({
      where: and(eq(links.id, linkId), eq(links.userId, userId)),
      columns: {
        id: true,
        token: true,
      },
      with: {
        files: {
          columns: {
            url: true,
            id: true,
          },
        },
      },
    });

    return result ?? null;
  }

  async findLinkDetailsByIdAndUser(linkId: string, userId: string) {
    const result = await this.client.query.links.findFirst({
      where: and(eq(links.id, linkId), eq(links.userId, userId)),
    });
    return result ?? null;
  }

  async updateLink(
    linkId: string,
    userId: string,
    data: { name?: string; expiresAt?: Date; maxUploads?: number },
  ) {
    const [updated] = await this.client
      .update(links)
      .set({
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.expiresAt !== undefined ? { expiresAt: data.expiresAt } : {}),
        ...(data.maxUploads !== undefined ? { maxUploads: data.maxUploads } : {}),
        updatedAt: new Date(),
      })
      .where(and(eq(links.id, linkId), eq(links.userId, userId)))
      .returning();

    return updated ?? null;
  }

  async findLinkByToken(token: string) {
    const result = await this.client.select().from(links).where(eq(links.token, token)).limit(1);

    return result[0] ?? null;
  }

  async findLinkByTokenAndUserId(token: string, userId: string) {
    const result = await this.client
      .select()
      .from(links)
      .where(and(eq(links.token, token), eq(links.userId, userId)))
      .limit(1);

    return result[0] ?? null;
  }

  async findLinkUploadCount(linkId: string) {
    const result = await this.client
      .select({ uploadCount: links.uploadCount })
      .from(links)
      .where(eq(links.id, linkId))
      .limit(1);

    return result[0] ?? null;
  }

  async findLinkWithFilesByTokenAndUserId(
    linkId: string,
    token: string,
    userId: string,
    skip: number,
    limit: number,
    opts: FileListOptions = {},
  ) {
    const link = await this.client.query.links.findFirst({
      where: and(eq(links.id, linkId), eq(links.userId, userId), eq(links.token, token)),
      columns: { id: true, token: true },
    });

    if (!link) {
      logger.warn({ linkId, userId }, "Could not find link for file listing");
      return null;
    }

    const conditions: SQL[] = [eq(files.uploadLinkId, linkId), eq(files.status, "CONFIRMED")];
    if (opts.q) {
      // Escape LIKE wildcards so the search is a plain "name contains".
      const term = opts.q.replace(/[\\%_]/g, "\\$&");
      conditions.push(ilike(files.name, `%${term}%`));
    }
    if (opts.filter === "HIDE") {
      conditions.push(eq(files.filter, "HIDE"));
    } else if (opts.filter === "STAR") {
      conditions.push(eq(files.filter, "STAR"));
    } else if (opts.filter === "VISIBLE") {
      conditions.push(or(isNull(files.filter), ne(files.filter, "HIDE"))!);
    }
    // id breaks ties so pages don't overlap or skip rows.
    const orderBy = {
      newest: [desc(files.createdAt), desc(files.id)],
      oldest: [asc(files.createdAt), asc(files.id)],
      name: [asc(sql`lower(${files.name})`), asc(files.id)],
      size: [desc(files.size), desc(files.id)],
    }[opts.sort ?? "newest"];

    const [fileList, countRows] = await Promise.all([
      this.client.query.files.findMany({
        where: and(...conditions),
        columns: {
          id: true,
          name: true,
          url: true,
          size: true,
          filter: true,
          createdAt: true,
        },
        offset: skip,
        limit: limit,
        orderBy,
      }),
      this.client
        .select({
          hidden: sql<number>`COALESCE(SUM(CASE WHEN ${files.filter} = 'HIDE' THEN 1 ELSE 0 END), 0)`,
          starred: sql<number>`COALESCE(SUM(CASE WHEN ${files.filter} = 'STAR' THEN 1 ELSE 0 END), 0)`,
          visible: sql<number>`COALESCE(SUM(CASE WHEN ${files.filter} IS NULL OR ${files.filter} <> 'HIDE' THEN 1 ELSE 0 END), 0)`,
        })
        .from(files)
        .where(and(eq(files.uploadLinkId, linkId), eq(files.status, "CONFIRMED"))),
    ]);

    const counts = {
      visible: Number(countRows[0]?.visible ?? 0),
      hidden: Number(countRows[0]?.hidden ?? 0),
      starred: Number(countRows[0]?.starred ?? 0),
    };
    return { ...link, files: fileList, counts };
  }

  async findUserLinks(userId: string, query: string, skip: number, limit: number) {
    const result = await this.client
      .select({
        id: links.id,
        name: links.name,
        token: links.token,
        createdAt: links.createdAt,
        maxUploads: links.maxUploads,
        expiresAt: links.expiresAt,
        uploadCount: links.uploadCount,
      })
      .from(links)
      .where(
        and(
          eq(links.userId, userId),
          or(ilike(links.name, `%${query}%`), ilike(links.token, `%${query}%`)),
        ),
      )
      .offset(skip)
      .limit(limit)
      .orderBy(sql`${links.createdAt} DESC`);

    return result;
  }

  // Keyset-paginated by id: the caller deletes each page, which would shift an OFFSET
  // window and skip rows. Only the columns the cleanup needs.
  async find_expired_links(limit: number, afterId?: string, now: Date = new Date()) {
    const expired = lt(links.expiresAt, now);
    return this.client.query.links.findMany({
      columns: { id: true },
      where: afterId ? and(expired, gt(links.id, afterId)) : expired,
      with: { files: { columns: { id: true, url: true } } },
      orderBy: asc(links.id),
      limit,
    });
  }

  async delete_links_by_ids(ids: string[]) {
    if (ids.length === 0) return [];
    return this.client.delete(links).where(inArray(links.id, ids)).returning({ id: links.id });
  }
}
