CREATE TABLE `practice_watch` (
	`id` integer PRIMARY KEY NOT NULL,
	`lease` integer NOT NULL,
	`beat` integer DEFAULT 0 NOT NULL,
	`failures` integer DEFAULT 0 NOT NULL,
	`incident` integer DEFAULT 0 NOT NULL,
	`recovered` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE `practice_accounts` ADD `next_check` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX `practice_due` ON `practice_accounts` (`next_check`);