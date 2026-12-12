CREATE TYPE "public"."event_category" AS ENUM('concert', 'conference', 'sports', 'theatre', 'other');--> statement-breakpoint
CREATE TABLE "events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_code" text NOT NULL,
	"name" text NOT NULL,
	"venue" text NOT NULL,
	"category" "event_category" NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"price_paise" integer NOT NULL,
	"capacity" integer NOT NULL,
	"seats_available" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "events_event_code_unique" UNIQUE("event_code"),
	CONSTRAINT "events_code_normalised" CHECK ("events"."event_code" = lower(btrim("events"."event_code"))),
	CONSTRAINT "events_capacity_non_negative" CHECK ("events"."capacity" >= 0),
	CONSTRAINT "events_price_non_negative" CHECK ("events"."price_paise" >= 0),
	CONSTRAINT "events_seats_available_in_range" CHECK ("events"."seats_available" >= 0 AND "events"."seats_available" <= "events"."capacity")
);
--> statement-breakpoint
CREATE INDEX "events_starts_at_idx" ON "events" USING btree ("starts_at");