CREATE TABLE `relay_admin_auth_attempts` (
	`user_id` int NOT NULL,
	`failure_count` int NOT NULL DEFAULT 0,
	`window_started_at` timestamp NOT NULL DEFAULT (now()),
	`locked_until` timestamp,
	CONSTRAINT `relay_admin_auth_attempts_user_id` PRIMARY KEY(`user_id`)
);
--> statement-breakpoint
ALTER TABLE `relay_admin_auth_attempts` ADD CONSTRAINT `relay_admin_auth_attempts_user_id_relay_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `relay_users`(`id`) ON DELETE cascade ON UPDATE no action;