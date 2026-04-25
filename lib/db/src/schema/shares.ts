import {
  pgTable,
  text,
  timestamp,
  varchar,
  bigint,
  uuid,
} from "drizzle-orm/pg-core";

export const sharesTable = pgTable("shares", {
  key: varchar("key", { length: 6 }).primaryKey(),
  type: varchar("type", { length: 16 }).notNull(),
  textContent: text("text_content"),
  encText: text("enc_text"),
  wrappedKey: text("wrapped_key"),
  salt: text("salt"),
  keyIv: text("key_iv"),
  contentIv: text("content_iv"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

export const shareFilesTable = pgTable("share_files", {
  id: uuid("id").defaultRandom().primaryKey(),
  shareKey: varchar("share_key", { length: 6 })
    .notNull()
    .references(() => sharesTable.key, { onDelete: "cascade" }),
  filename: text("filename").notNull(),
  mimeType: text("mime_type").notNull(),
  size: bigint("size", { mode: "number" }).notNull(),
  objectPath: text("object_path").notNull(),
  wrappedKey: text("wrapped_key"),
  salt: text("salt"),
  keyIv: text("key_iv"),
  contentIv: text("content_iv"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
});

export type ShareRow = typeof sharesTable.$inferSelect;
export type ShareFileRow = typeof shareFilesTable.$inferSelect;
