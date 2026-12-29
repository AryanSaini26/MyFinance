CREATE TABLE `committee_rooms` (
	`id` text PRIMARY KEY NOT NULL,
	`facilitator` text NOT NULL,
	`agenda` text NOT NULL,
	`ballots` text DEFAULT '{}' NOT NULL,
	`count` integer DEFAULT 0 NOT NULL,
	`closed` integer,
	`expires` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `committee_expiry` ON `committee_rooms` (`expires`);