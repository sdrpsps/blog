CREATE TABLE `posts` (
	`id` text PRIMARY KEY NOT NULL,
	`slug` text NOT NULL,
	`owner` text NOT NULL,
	`idempotency_key` text,
	`request_hash` text,
	`draft_version` text,
	`public_version` text,
	`first_published_at` text,
	`public_updated_at` text,
	`action_by` text,
	`action_at` text,
	`last_action` text,
	`created_at` text,
	`updated_at` text,
	FOREIGN KEY (`draft_version`) REFERENCES `revisions`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`public_version`) REFERENCES `revisions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `posts_slug_unique` ON `posts` (`slug`);--> statement-breakpoint
CREATE INDEX `idx_posts_public` ON `posts` ("first_published_at" desc,`slug`) WHERE "posts"."public_version" IS NOT NULL;--> statement-breakpoint
CREATE INDEX `idx_posts_updated` ON `posts` ("updated_at" desc,`slug`);--> statement-breakpoint
CREATE UNIQUE INDEX `posts_owner_idempotency_key_unique` ON `posts` (`owner`,`idempotency_key`);--> statement-breakpoint
CREATE TABLE `publication_events` (
	`id` integer PRIMARY KEY NOT NULL,
	`post_id` text NOT NULL,
	`version` text,
	`previous_version` text,
	`actor` text NOT NULL,
	`created_at` text NOT NULL,
	`action` text,
	FOREIGN KEY (`post_id`) REFERENCES `posts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`version`) REFERENCES `revisions`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`previous_version`) REFERENCES `revisions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `publication_events_by_post` ON `publication_events` (`post_id`,"id" desc);--> statement-breakpoint
CREATE INDEX `idx_publication_events_post_version` ON `publication_events` (`post_id`,`version`) WHERE "publication_events"."version" IS NOT NULL;--> statement-breakpoint
CREATE TABLE `revisions` (
	`id` text PRIMARY KEY NOT NULL,
	`post_id` text NOT NULL,
	`title` text NOT NULL,
	`markdown` text NOT NULL,
	`summary` text,
	`tags` text DEFAULT '[]' NOT NULL,
	`cover` text,
	`actor` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`post_id`) REFERENCES `posts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `revisions_by_post` ON `revisions` (`post_id`,"created_at" desc);--> statement-breakpoint
CREATE TABLE `widgets` (
	`slug` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`code` text NOT NULL,
	`css` text DEFAULT '' NOT NULL,
	`updated_by` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_widgets_updated` ON `widgets` ("updated_at" desc,`slug`);

--> statement-breakpoint
CREATE TRIGGER `advance_draft` AFTER INSERT ON `revisions` BEGIN
	UPDATE `posts` SET `draft_version` = NEW.`id`, `updated_at` = NEW.`created_at` WHERE `id` = NEW.`post_id`;
END;
--> statement-breakpoint
CREATE TRIGGER `record_publication` AFTER UPDATE OF `public_version` ON `posts`
WHEN NEW.`public_version` IS NOT OLD.`public_version` BEGIN
	INSERT INTO `publication_events`(`post_id`, `action`, `version`, `previous_version`, `actor`, `created_at`)
	VALUES (
		NEW.`id`,
		COALESCE(NEW.`last_action`, CASE WHEN NEW.`public_version` IS NULL THEN 'unpublish' ELSE 'publish' END),
		NEW.`public_version`, OLD.`public_version`, NEW.`action_by`, NEW.`action_at`
	);
END;
