import { describe, it, expect } from "bun:test";
import { deleteObjects, MAX_KEYS_PER_DELETE } from "./delete-objects";

const file = (n: number) => ({ id: `id-${n}`, url: `https://cdn.example.com/uploads/${n}` });

function fakeClient(respond: (keys: string[]) => any) {
  const calls: string[][] = [];
  return {
    calls,
    send: async (cmd: any) => {
      const keys = cmd.input.Delete.Objects.map((o: any) => o.Key);
      calls.push(keys);
      return respond(keys);
    },
  };
}

describe("deleteObjects", () => {
  it("deletes all files in one call and reports no failures", async () => {
    const client = fakeClient(() => ({}));
    const res = await deleteObjects(client as any, "bucket", [file(1), file(2), file(3)]);
    expect(client.calls).toEqual([["uploads/1", "uploads/2", "uploads/3"]]);
    expect(res.failedIds).toEqual([]);
  });

  it("splits into calls of at most 1000 keys", async () => {
    const client = fakeClient(() => ({}));
    const files = Array.from({ length: MAX_KEYS_PER_DELETE + 5 }, (_, i) => file(i));
    await deleteObjects(client as any, "bucket", files);
    expect(client.calls.map((c) => c.length)).toEqual([MAX_KEYS_PER_DELETE, 5]);
  });

  it("maps per-key errors back to file ids and ignores NoSuchKey", async () => {
    const client = fakeClient(() => ({
      Errors: [
        { Key: "uploads/2", Code: "AccessDenied" },
        { Key: "uploads/3", Code: "NoSuchKey" },
      ],
    }));
    const res = await deleteObjects(client as any, "bucket", [file(1), file(2), file(3)]);
    expect(res.failedIds).toEqual(["id-2"]);
  });

  it("fails the whole batch when the call throws", async () => {
    const client = fakeClient(() => {
      throw new Error("network");
    });
    const res = await deleteObjects(client as any, "bucket", [file(1), file(2)]);
    expect(res.failedIds.sort()).toEqual(["id-1", "id-2"]);
  });

  it("fails a file with an invalid URL without blocking the rest", async () => {
    const client = fakeClient(() => ({}));
    const res = await deleteObjects(client as any, "bucket", [{ id: "bad", url: "nope" }, file(1)]);
    expect(client.calls).toEqual([["uploads/1"]]);
    expect(res.failedIds).toEqual(["bad"]);
  });
});
