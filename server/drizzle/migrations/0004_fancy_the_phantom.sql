CREATE TABLE "user_learning_settings" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"implicit_learning" boolean DEFAULT true NOT NULL,
	"evidence_cleared_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "user_learning_settings" ADD CONSTRAINT "user_learning_settings_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;