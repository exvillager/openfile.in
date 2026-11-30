import { createApp } from "../app";

const app = createApp();

const port = process.env.PORT;

if (!port) {
  throw new Error("PORT environment variable is not set.");
}

Bun.serve({
  port,
  // same cast as serve.ts: DieselFetchHandler does not match Bun.serve's fetch type
  fetch: app.fetch as any,
});
console.log(`is server started ? -> ${port}`);
