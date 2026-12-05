CREATE TABLE `relay_email_codes` (
	`email` varchar(320) NOT NULL,
	`purpose` enum('signup','reset') NOT NULL,
	`code_hash` varchar(64) NOT NULL,
	`attempts` int NOT NULL DEFAULT 0,
	`expires_at` timestamp NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `relay_email_codes_email_purpose_idx` UNIQUE(`email`,`purpose`)
);
