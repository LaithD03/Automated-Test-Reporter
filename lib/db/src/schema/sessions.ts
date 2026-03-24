import { pgTable, serial, text, integer, timestamp, pgEnum } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const sessionStatusEnum = pgEnum("session_status", ["pending", "running", "completed", "failed"]);

export const findingTypeEnum = pgEnum("finding_type", [
  "broken_link",
  "broken_button",
  "form_error",
  "navigation_error",
  "console_error",
  "missing_element",
  "slow_response",
  "http_error",
  "redirect_loop",
  "passed",
]);

export const findingSeverityEnum = pgEnum("finding_severity", ["critical", "high", "medium", "low", "info"]);

export const sessionsTable = pgTable("sessions", {
  id: serial("id").primaryKey(),
  url: text("url").notNull(),
  name: text("name"),
  status: sessionStatusEnum("status").notNull().default("pending"),
  currentStep: text("current_step"),
  currentUrl: text("current_url"),
  progress: integer("progress").notNull().default(0),
  totalTests: integer("total_tests"),
  passedTests: integer("passed_tests"),
  failedTests: integer("failed_tests"),
  crawledUrls: text("crawled_urls"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  completedAt: timestamp("completed_at"),
});

export const findingsTable = pgTable("findings", {
  id: serial("id").primaryKey(),
  sessionId: integer("session_id").notNull().references(() => sessionsTable.id, { onDelete: "cascade" }),
  findingKey: text("finding_key").notNull(),
  type: findingTypeEnum("type").notNull(),
  severity: findingSeverityEnum("severity").notNull(),
  title: text("title").notNull(),
  description: text("description").notNull(),
  element: text("element"),
  location: text("location"),
  expected: text("expected"),
  actual: text("actual"),
  steps: text("steps"),
  sourceUrl: text("source_url"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const insertSessionSchema = createInsertSchema(sessionsTable).omit({ id: true, createdAt: true, completedAt: true });
export const insertFindingSchema = createInsertSchema(findingsTable).omit({ id: true, createdAt: true });

export type Session = typeof sessionsTable.$inferSelect;
export type InsertSession = z.infer<typeof insertSessionSchema>;
export type Finding = typeof findingsTable.$inferSelect;
export type InsertFinding = z.infer<typeof insertFindingSchema>;
