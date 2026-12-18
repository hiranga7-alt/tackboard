import { integer, jsonb, pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core";

/* ---------- Auth.js tables (shape required by @auth/drizzle-adapter) ---------- */

export const users = pgTable("user", {
  id: text("id").primaryKey().$defaultFn(() => crypto.randomUUID()),
  name: text("name"),
  email: text("email").unique(),
  emailVerified: timestamp("emailVerified", { mode: "date" }),
  image: text("image"),
});

export const accounts = pgTable(
  "account",
  {
    userId: text("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    provider: text("provider").notNull(),
    providerAccountId: text("providerAccountId").notNull(),
    refresh_token: text("refresh_token"),
    access_token: text("access_token"),
    expires_at: integer("expires_at"),
    token_type: text("token_type"),
    scope: text("scope"),
    id_token: text("id_token"),
    session_state: text("session_state"),
  },
  (t) => [primaryKey({ columns: [t.provider, t.providerAccountId] })],
);

export const sessions = pgTable("session", {
  sessionToken: text("sessionToken").primaryKey(),
  userId: text("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
  expires: timestamp("expires", { mode: "date" }).notNull(),
});

export const verificationTokens = pgTable(
  "verificationToken",
  {
    identifier: text("identifier").notNull(),
    token: text("token").notNull(),
    expires: timestamp("expires", { mode: "date" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.identifier, t.token] })],
);

/* ---------- App tables ---------- */

export type LinkRole = "none" | "view" | "edit";
export type MemberRole = "viewer" | "editor";

export const boards = pgTable("board", {
  id: text("id").primaryKey(),
  name: text("name").notNull().default("Untitled board"),
  ownerId: text("ownerId").notNull().references(() => users.id, { onDelete: "cascade" }),
  linkRole: text("linkRole").$type<LinkRole>().notNull().default("none"),
  linkToken: text("linkToken").notNull(),
  /** Last saved copy of the board's items, so content is never only in Liveblocks. */
  snapshot: jsonb("snapshot").$type<unknown[]>(),
  /** The owner's folder ("space") for this board. */
  space: text("space"),
  createdAt: timestamp("createdAt", { mode: "date" }).notNull().defaultNow(),
  updatedAt: timestamp("updatedAt", { mode: "date" }).notNull().defaultNow(),
});

/** People a board is shared with, keyed by lower-cased email so invites work before the person signs up. */
export const boardMembers = pgTable(
  "board_member",
  {
    boardId: text("boardId").notNull().references(() => boards.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: text("role").$type<MemberRole>().notNull().default("editor"),
    /** "invite" (added by the owner) or "link" (joined through a share link; removed when the link is turned off). */
    via: text("via").notNull().default("invite"),
    addedAt: timestamp("addedAt", { mode: "date" }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.boardId, t.email] })],
);

/** Saved copies of a board: automatic (every ~10 minutes of changes) or named by someone. */
export const boardVersions = pgTable("board_version", {
  id: text("id").primaryKey(),
  boardId: text("boardId").notNull().references(() => boards.id, { onDelete: "cascade" }),
  name: text("name"),
  count: integer("count").notNull().default(0),
  items: jsonb("items").$type<unknown[]>().notNull(),
  createdAt: timestamp("createdAt", { mode: "date" }).notNull().defaultNow(),
});

/** Boards a person has starred. */
export const boardStars = pgTable(
  "board_star",
  {
    userId: text("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
    boardId: text("boardId").notNull().references(() => boards.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.userId, t.boardId] })],
);

/** A user's own saved templates ("My templates"). */
export const userTemplates = pgTable("user_template", {
  id: text("id").primaryKey(),
  userId: text("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  items: jsonb("items").$type<unknown[]>().notNull(),
  createdAt: timestamp("createdAt", { mode: "date" }).notNull().defaultNow(),
});
