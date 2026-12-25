CREATE TABLE `practice_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`challenge` text NOT NULL,
	`owner` text,
	`expires` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `practice_sessions_challenge_unique` ON `practice_sessions` (`challenge`);