CREATE INDEX "DeletedFile_status_attempts_idx" ON "DeletedFile" USING btree ("status","attempts");--> statement-breakpoint
CREATE INDEX "File_userId_status_idx" ON "File" USING btree ("userId","status");--> statement-breakpoint
CREATE UNIQUE INDEX "Link_token_key" ON "Link" USING btree ("token");--> statement-breakpoint
CREATE INDEX "Link_userId_createdAt_idx" ON "Link" USING btree ("userId","createdAt");--> statement-breakpoint
CREATE INDEX "Link_expiresAt_idx" ON "Link" USING btree ("expiresAt");