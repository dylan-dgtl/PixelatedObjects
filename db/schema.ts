import { index, integer, pgTable, serial, text, timestamp, uniqueIndex, varchar } from "drizzle-orm/pg-core";

export const orders = pgTable(
  "orders",
  {
    id: serial().primaryKey(),
    stripeSessionId: varchar("stripe_session_id", { length: 255 }),
    email: varchar("email", { length: 320 }).notNull(),
    handles: text("handles").notNull(),
    amountCents: integer("amount_cents").notNull(),
    currency: varchar("currency", { length: 3 }).notNull().default("cad"),
    paymentStatus: varchar("payment_status", { length: 32 }).notNull(),
    source: varchar("source", { length: 16 }).notNull(),
    emailStatus: varchar("email_status", { length: 32 }).notNull().default("pending"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("orders_stripe_session_id_unique").on(table.stripeSessionId),
    index("orders_email_idx").on(table.email),
  ],
);
