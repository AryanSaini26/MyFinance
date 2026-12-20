CREATE TABLE `records` (
	`owner` text NOT NULL,
	`currency` text NOT NULL,
	`kind` text NOT NULL,
	`version` integer NOT NULL,
	`data` text NOT NULL,
	`created` text NOT NULL,
	PRIMARY KEY(`owner`, `currency`, `kind`)
);
--> statement-breakpoint
CREATE TABLE `versions` (
	`owner` text NOT NULL,
	`currency` text NOT NULL,
	`revision` integer NOT NULL,
	`request` text NOT NULL,
	`payload` text NOT NULL,
	`result` text NOT NULL,
	`created` text NOT NULL,
	`archived` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`owner`, `currency`, `revision`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `unique_request` ON `versions` (`owner`,`currency`,`request`);