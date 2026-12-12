-- On a live upgrade apply only after the new Worker serves the migrated article.
-- Local installations that already retired both tables have nothing left to drop.
DROP TABLE IF EXISTS component_stage;
--> statement-breakpoint
DROP TABLE IF EXISTS widgets;
