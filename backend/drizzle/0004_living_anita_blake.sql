ALTER TABLE "events" DROP CONSTRAINT "events_code_normalised";--> statement-breakpoint
UPDATE "events" SET "event_code" = upper(btrim("event_code"));--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_event_code_normalised" CHECK ("events"."event_code" = upper(btrim("events"."event_code")));