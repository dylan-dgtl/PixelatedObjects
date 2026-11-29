CREATE TABLE "orders" (
	"id" serial PRIMARY KEY,
	"stripe_session_id" varchar(255),
	"email" varchar(320) NOT NULL,
	"handles" text NOT NULL,
	"amount_cents" integer NOT NULL,
	"currency" varchar(3) DEFAULT 'cad' NOT NULL,
	"payment_status" varchar(32) NOT NULL,
	"source" varchar(16) NOT NULL,
	"email_status" varchar(32) DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "orders_stripe_session_id_unique" ON "orders" ("stripe_session_id");--> statement-breakpoint
CREATE INDEX "orders_email_idx" ON "orders" ("email");