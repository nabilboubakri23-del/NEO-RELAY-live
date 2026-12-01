ALTER TABLE `relay_bot_links` ADD `link_status` varchar(16) DEFAULT 'active' NOT NULL;--> statement-breakpoint
ALTER TABLE `relay_bot_links` ADD `pending_expires_at` timestamp;