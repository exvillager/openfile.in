CREATE TABLE "AppLock" (
	"id" uuid PRIMARY KEY NOT NULL,
	"userId" uuid NOT NULL,
	"pinHash" text NOT NULL,
	"shouldLock" boolean DEFAULT true NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "AppLock_userId_unique" UNIQUE("userId")
);
