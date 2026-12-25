CREATE TABLE `experiments` (
	`owner` text NOT NULL,
	`project` text NOT NULL,
	`state` text NOT NULL,
	`revision` text NOT NULL,
	PRIMARY KEY(`owner`, `project`)
);
