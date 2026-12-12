CREATE TABLE "question_usage" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "question_usage" ADD CONSTRAINT "question_usage_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "question_usage_user_created_idx" ON "question_usage" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "question_usage_created_idx" ON "question_usage" USING btree ("created_at");