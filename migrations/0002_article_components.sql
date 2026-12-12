-- Stage the verified snapshot with scripts/migrate-components.mjs before applying
-- this migration to a populated database. Fresh installations need no staging.
CREATE TABLE IF NOT EXISTS component_stage (
  kind TEXT NOT NULL, id TEXT NOT NULL, original TEXT NOT NULL,
  markdown TEXT NOT NULL, build TEXT NOT NULL, PRIMARY KEY(kind, id)
);
--> statement-breakpoint
CREATE TABLE component_snapshot_required (ok INTEGER CHECK(ok = 1));
--> statement-breakpoint
INSERT INTO component_snapshot_required SELECT
  NOT EXISTS (SELECT 1 FROM widgets w WHERE NOT EXISTS (
    SELECT 1 FROM component_stage s WHERE s.kind='source' AND s.id=w.slug AND s.original=w.code AND s.markdown=w.css))
  AND NOT EXISTS (SELECT 1 FROM revisions r WHERE (instr(r.markdown,'!widget') OR EXISTS (SELECT 1 FROM widgets))
    AND NOT EXISTS (SELECT 1 FROM component_stage s WHERE s.kind='revision' AND s.id=r.id AND s.original=r.markdown
      AND length(s.markdown)>0 AND json_valid(s.build) AND json_extract(s.build,'$.diagnostics')='[]'))
  AND NOT EXISTS (SELECT 1 FROM component_stage s WHERE s.kind='revision'
    AND NOT EXISTS (SELECT 1 FROM revisions r WHERE s.id=r.id AND s.original=r.markdown));
--> statement-breakpoint
ALTER TABLE revisions ADD compiled_components text;
--> statement-breakpoint
UPDATE revisions SET markdown=s.markdown, compiled_components=s.build
FROM component_stage s WHERE s.kind='revision' AND s.id=revisions.id;
--> statement-breakpoint
DROP TABLE component_snapshot_required;
