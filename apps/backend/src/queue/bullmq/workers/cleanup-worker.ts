import { Worker } from "bullmq";
// cleanupExpiredLinks.ts is fully commented out (expired links are handled by cleanup.service.ts).
// import { cleanupExpiredLinks } from "../../../utils/cleanupExpiredLinks";
import { redis } from "../../../config/redis";

// new Worker('cleanup', async () => {
//     await cleanupExpiredLinks()
// },{connection:redis})
