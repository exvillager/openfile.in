// Bun test

import { describe, it, expect, beforeAll } from "bun:test";
import UserRepositoryDrizzle from "./user.drizzle";
import { createDBClient } from "@/config/db";

const mockClient = createDBClient("drizzle");
const TEST_USER_ID = "00000000-0000-0000-0000-000000000001";

describe("UserRepositoryDrizzle", () => {
  let repo: UserRepositoryDrizzle;

  beforeAll(() => {
    repo = UserRepositoryDrizzle.getInstance(mockClient as any);
  });

  it("should create a new user and subscription", async () => {
    // createUser is now (username, password); OAuth/email signup is disabled
    const username = `testuser${Date.now()}`;
    const user = await repo.createUser(username, "test-password");
    expect(user).not.toBeNull();
    expect(user?.username).toBe(username);
    // expect(user?.email).toBe("testuser@example.com");
  });

  // findUserByEmail was removed with email auth; usernames are the lookup key now
  it("should find user by username", async () => {
    const user = await repo.findUserByUsername("testuser");
    expect(user).not.toBeNull();
    expect(user?.username).toBe("testuser");
  });

  it("should find user by id", async () => {
    // ids are UUIDs in the schema
    const user = await repo.findUserId(TEST_USER_ID);
    expect(user).not.toBeNull();
    expect(user?.id).toBe(TEST_USER_ID);
  });

  it("should fetch user and plan name", async () => {
    const result = await repo.findUserAndPlanName(TEST_USER_ID);
    expect(result).not.toBeNull();
    expect(result?.subscription?.planName).toBe("enterprise");
  });
});
