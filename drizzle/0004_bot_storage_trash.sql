CREATE TABLE `relay_bot_key_envelopes` (
	`bot_link_id` int NOT NULL,
	`wrapped_key` varchar(128) NOT NULL,
	`nonce` varchar(32) NOT NULL,
	`auth_tag` varchar(32) NOT NULL,
	`key_version` int NOT NULL DEFAULT 1,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `relay_bot_key_envelopes_bot_link_id` PRIMARY KEY(`bot_link_id`)
);
--> statement-breakpoint
ALTER TABLE `relay_bot_links` ADD `deleted_at` timestamp;--> statement-breakpoint
ALTER TABLE `relay_bot_links` ADD `status_before_trash` varchar(16);--> statement-breakpoint
ALTER TABLE `relay_bot_links` ADD `last_connected_at` timestamp;--> statement-breakpoint
ALTER TABLE `relay_bot_key_envelopes` ADD CONSTRAINT `relay_bot_key_envelopes_bot_link_id_relay_bot_links_id_fk` FOREIGN KEY (`bot_link_id`) REFERENCES `relay_bot_links`(`id`) ON DELETE cascade ON UPDATE no action;