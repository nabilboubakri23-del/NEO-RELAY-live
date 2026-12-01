CREATE TABLE `relay_bot_links` (
	`id` int AUTO_INCREMENT NOT NULL,
	`user_id` int NOT NULL,
	`owner_number` varchar(15) NOT NULL,
	`provider` enum('whatsapp','telegram') NOT NULL DEFAULT 'whatsapp',
	`label` varchar(80),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `relay_bot_links_id` PRIMARY KEY(`id`),
	CONSTRAINT `relay_bot_links_owner_number_unique` UNIQUE(`owner_number`),
	CONSTRAINT `relay_bot_links_user_number_idx` UNIQUE(`user_id`,`owner_number`)
);
--> statement-breakpoint
CREATE TABLE `relay_oauth_states` (
	`state_hash` varchar(64) NOT NULL,
	`nonce_hash` varchar(64) NOT NULL,
	`redirect_uri` varchar(1024) NOT NULL,
	`expires_at` timestamp NOT NULL,
	CONSTRAINT `relay_oauth_states_state_hash` PRIMARY KEY(`state_hash`)
);
--> statement-breakpoint
CREATE TABLE `relay_sessions` (
	`token_hash` varchar(64) NOT NULL,
	`user_id` int NOT NULL,
	`expires_at` timestamp NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `relay_sessions_token_hash` PRIMARY KEY(`token_hash`),
	CONSTRAINT `relay_sessions_user_token_idx` UNIQUE(`user_id`,`token_hash`)
);
--> statement-breakpoint
CREATE TABLE `relay_users` (
	`id` int AUTO_INCREMENT NOT NULL,
	`email` varchar(320) NOT NULL,
	`password_hash` varchar(255),
	`google_sub` varchar(255),
	`name` varchar(160) NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `relay_users_id` PRIMARY KEY(`id`),
	CONSTRAINT `relay_users_email_unique` UNIQUE(`email`),
	CONSTRAINT `relay_users_google_sub_unique` UNIQUE(`google_sub`)
);
--> statement-breakpoint
ALTER TABLE `relay_bot_links` ADD CONSTRAINT `relay_bot_links_user_id_relay_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `relay_users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `relay_sessions` ADD CONSTRAINT `relay_sessions_user_id_relay_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `relay_users`(`id`) ON DELETE cascade ON UPDATE no action;