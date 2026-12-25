CREATE TABLE `paper_books` (
	`owner` text NOT NULL,
	`slot` integer NOT NULL,
	`version` text NOT NULL,
	`updated` integer NOT NULL,
	`tape` text NOT NULL,
	PRIMARY KEY(`owner`, `slot`)
);
--> statement-breakpoint
CREATE TABLE `practice_health` (
	`bucket` integer NOT NULL,
	`route` text NOT NULL,
	`hits` integer NOT NULL,
	`failures` integer NOT NULL,
	`slow` integer NOT NULL,
	`elapsed` integer NOT NULL,
	PRIMARY KEY(`bucket`, `route`)
);
