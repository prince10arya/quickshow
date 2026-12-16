CREATE TYPE "public"."evidence_source" AS ENUM('explicit_permanent', 'independent_selection', 'recommendation_modified', 'explicit_rejection', 'recommendation_accepted', 'search_behavior', 'system_selection', 'temporary_preference', 'booking_for_other');--> statement-breakpoint
CREATE TYPE "public"."preference_event_type" AS ENUM('booking_completed', 'booking_failed', 'booking_cancelled', 'user_selection', 'recommendation_accepted', 'recommendation_rejected', 'preference_stated', 'preference_corrected', 'temporary_override', 'search_activity');--> statement-breakpoint
CREATE TYPE "public"."preference_polarity" AS ENUM('positive', 'negative');--> statement-breakpoint
CREATE TYPE "public"."preference_scope" AS ENUM('session', 'permanent');--> statement-breakpoint
CREATE TYPE "public"."preference_status" AS ENUM('candidate', 'active', 'rejected', 'inactive');--> statement-breakpoint
CREATE TYPE "public"."recommendation_kind" AS ENUM('movie', 'show', 'seat');--> statement-breakpoint
CREATE TYPE "public"."recommendation_outcome" AS ENUM('pending', 'accepted', 'modified', 'rejected', 'ignored');--> statement-breakpoint
CREATE TYPE "public"."selection_origin" AS ENUM('user', 'agent_recommendation', 'system');--> statement-breakpoint
CREATE TABLE "preference_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"session_id" uuid,
	"booking_id" uuid,
	"recommendation_id" uuid,
	"event_type" "preference_event_type" NOT NULL,
	"key" text NOT NULL,
	"value" jsonb NOT NULL,
	"evidence_source" "evidence_source" NOT NULL,
	"scope" "preference_scope" NOT NULL,
	"polarity" "preference_polarity" DEFAULT 'positive' NOT NULL,
	"base_weight" real DEFAULT 0 NOT NULL,
	"context" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"idempotency_key" text NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "preference_events_weight_range" CHECK ("preference_events"."base_weight" between 0 and 1)
);
--> statement-breakpoint
CREATE TABLE "preference_learning_config" (
	"version" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "preference_learning_config_version_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"evidence_weights" jsonb NOT NULL,
	"confidence_thresholds" jsonb NOT NULL,
	"min_independent_observations" integer NOT NULL,
	"min_effective_weight" real NOT NULL,
	"half_life_days" real NOT NULL,
	"is_active" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "preference_learning_config_half_life_positive" CHECK ("preference_learning_config"."half_life_days" > 0),
	CONSTRAINT "preference_learning_config_minimums_non_negative" CHECK ("preference_learning_config"."min_independent_observations" >= 0 and "preference_learning_config"."min_effective_weight" >= 0)
);
--> statement-breakpoint
CREATE TABLE "recommendation_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"session_id" uuid,
	"booking_id" uuid,
	"kind" "recommendation_kind" NOT NULL,
	"available_alternatives" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"displayed_alternatives" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"recommended_options" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"selected_option" jsonb,
	"selection_origin" "selection_origin",
	"outcome" "recommendation_outcome" DEFAULT 'pending' NOT NULL,
	"policy_version" text DEFAULT 'v1' NOT NULL,
	"context" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone
);
--> statement-breakpoint
DROP INDEX "user_preferences_user_key_uq";--> statement-breakpoint
ALTER TABLE "booking_sessions" ADD COLUMN "slots" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "booking_sessions" ADD COLUMN "temporary_preferences" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "booking_sessions" ADD COLUMN "pending_confirmation" jsonb;--> statement-breakpoint
ALTER TABLE "user_preferences" ADD COLUMN "polarity" "preference_polarity" DEFAULT 'positive' NOT NULL;--> statement-breakpoint
ALTER TABLE "user_preferences" ADD COLUMN "status" "preference_status" DEFAULT 'active' NOT NULL;--> statement-breakpoint
ALTER TABLE "user_preferences" ADD COLUMN "positive_evidence" real DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "user_preferences" ADD COLUMN "negative_evidence" real DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "user_preferences" ADD COLUMN "independent_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "user_preferences" ADD COLUMN "last_observed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "user_preferences" ADD COLUMN "last_confirmed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "user_preferences" ADD COLUMN "last_calculated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "preference_events" ADD CONSTRAINT "preference_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "preference_events" ADD CONSTRAINT "preference_events_session_id_booking_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."booking_sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "preference_events" ADD CONSTRAINT "preference_events_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "preference_events" ADD CONSTRAINT "preference_events_recommendation_id_recommendation_events_id_fk" FOREIGN KEY ("recommendation_id") REFERENCES "public"."recommendation_events"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recommendation_events" ADD CONSTRAINT "recommendation_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recommendation_events" ADD CONSTRAINT "recommendation_events_session_id_booking_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."booking_sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recommendation_events" ADD CONSTRAINT "recommendation_events_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "preference_events_user_idempotency_uq" ON "preference_events" USING btree ("user_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "preference_events_user_key_occurred_idx" ON "preference_events" USING btree ("user_id","key","occurred_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "preference_events_session_idx" ON "preference_events" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "preference_events_booking_idx" ON "preference_events" USING btree ("booking_id");--> statement-breakpoint
CREATE UNIQUE INDEX "preference_learning_config_single_active_uq" ON "preference_learning_config" USING btree ("is_active") WHERE "preference_learning_config"."is_active";--> statement-breakpoint
CREATE INDEX "recommendation_events_user_created_idx" ON "recommendation_events" USING btree ("user_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "recommendation_events_session_idx" ON "recommendation_events" USING btree ("session_id");--> statement-breakpoint
CREATE UNIQUE INDEX "user_preferences_user_key_value_polarity_uq" ON "user_preferences" USING btree ("user_id","key","value","polarity");--> statement-breakpoint
CREATE INDEX "user_preferences_user_status_idx" ON "user_preferences" USING btree ("user_id","status");--> statement-breakpoint
ALTER TABLE "user_preferences" ADD CONSTRAINT "user_preferences_evidence_non_negative" CHECK ("user_preferences"."positive_evidence" >= 0 and "user_preferences"."negative_evidence" >= 0 and "user_preferences"."independent_count" >= 0);

ALTER TABLE user_preferences ADD COLUMN IF NOT EXISTS last_observed_at timestamptz;