-- Tackboard database schema for Neon Postgres.
-- Run once in the Neon SQL editor, or run `npm run db:push` instead (same result).

CREATE TABLE IF NOT EXISTS "user" (
  "id" text PRIMARY KEY,
  "name" text,
  "email" text UNIQUE,
  "emailVerified" timestamp,
  "image" text
);

CREATE TABLE IF NOT EXISTS "account" (
  "userId" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "type" text NOT NULL,
  "provider" text NOT NULL,
  "providerAccountId" text NOT NULL,
  "refresh_token" text,
  "access_token" text,
  "expires_at" integer,
  "token_type" text,
  "scope" text,
  "id_token" text,
  "session_state" text,
  PRIMARY KEY ("provider", "providerAccountId")
);

CREATE TABLE IF NOT EXISTS "session" (
  "sessionToken" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "expires" timestamp NOT NULL
);

CREATE TABLE IF NOT EXISTS "verificationToken" (
  "identifier" text NOT NULL,
  "token" text NOT NULL,
  "expires" timestamp NOT NULL,
  PRIMARY KEY ("identifier", "token")
);

CREATE TABLE IF NOT EXISTS "board" (
  "id" text PRIMARY KEY,
  "name" text NOT NULL DEFAULT 'Untitled board',
  "ownerId" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "linkRole" text NOT NULL DEFAULT 'none',
  "linkToken" text NOT NULL,
  "snapshot" jsonb,
  "createdAt" timestamp NOT NULL DEFAULT now(),
  "updatedAt" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "board_owner_idx" ON "board" ("ownerId");

CREATE TABLE IF NOT EXISTS "board_member" (
  "boardId" text NOT NULL REFERENCES "board"("id") ON DELETE CASCADE,
  "email" text NOT NULL,
  "role" text NOT NULL DEFAULT 'editor',
  "via" text NOT NULL DEFAULT 'invite',
  "addedAt" timestamp NOT NULL DEFAULT now(),
  PRIMARY KEY ("boardId", "email")
);
CREATE INDEX IF NOT EXISTS "board_member_email_idx" ON "board_member" ("email");

-- Added in the "version history, stars and spaces" update. Safe to run again on an existing database.
ALTER TABLE "board" ADD COLUMN IF NOT EXISTS "space" text;

CREATE TABLE IF NOT EXISTS "board_version" (
  "id" text PRIMARY KEY,
  "boardId" text NOT NULL REFERENCES "board"("id") ON DELETE CASCADE,
  "name" text,
  "count" integer NOT NULL DEFAULT 0,
  "items" jsonb NOT NULL,
  "createdAt" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "board_version_board_idx" ON "board_version" ("boardId", "createdAt");

CREATE TABLE IF NOT EXISTS "board_star" (
  "userId" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "boardId" text NOT NULL REFERENCES "board"("id") ON DELETE CASCADE,
  PRIMARY KEY ("userId", "boardId")
);

-- Added in the "home page and templates" update. Safe to run again.
CREATE TABLE IF NOT EXISTS "user_template" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "items" jsonb NOT NULL,
  "createdAt" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "user_template_user_idx" ON "user_template" ("userId", "createdAt");

-- Added in the "sharing, notifications and admin" update. Safe to run again.
ALTER TABLE "board" ADD COLUMN IF NOT EXISTS "linkPassword" text;
ALTER TABLE "board" ADD COLUMN IF NOT EXISTS "linkExpires" timestamp;
ALTER TABLE "board" ADD COLUMN IF NOT EXISTS "webhook" text;
CREATE TABLE IF NOT EXISTS "notification" (
  "id" text PRIMARY KEY,
  "email" text NOT NULL,
  "boardId" text REFERENCES "board"("id") ON DELETE CASCADE,
  "kind" text NOT NULL,
  "actor" text NOT NULL,
  "text" text NOT NULL,
  "createdAt" timestamp NOT NULL DEFAULT now(),
  "readAt" timestamp
);
CREATE INDEX IF NOT EXISTS "notification_email_idx" ON "notification" ("email", "createdAt");
CREATE TABLE IF NOT EXISTS "activity" (
  "id" text PRIMARY KEY,
  "boardId" text NOT NULL REFERENCES "board"("id") ON DELETE CASCADE,
  "actorId" text,
  "actor" text NOT NULL,
  "kind" text NOT NULL,
  "text" text NOT NULL,
  "createdAt" timestamp NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "activity_board_idx" ON "activity" ("boardId", "createdAt");
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "disabled" boolean;
ALTER TABLE "user" ADD COLUMN IF NOT EXISTS "createdAt" timestamp DEFAULT now();
ALTER TABLE "board" ADD COLUMN IF NOT EXISTS "syncId" text;
CREATE INDEX IF NOT EXISTS "board_sync_idx" ON "board" ("ownerId", "syncId");
CREATE TABLE IF NOT EXISTS "api_token" (
  "id" text PRIMARY KEY,
  "userId" text NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "name" text NOT NULL,
  "hash" text NOT NULL UNIQUE,
  "createdAt" timestamp NOT NULL DEFAULT now(),
  "lastUsedAt" timestamp
);
