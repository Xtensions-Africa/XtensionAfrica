CREATE TYPE notify_channel AS ENUM ('email','sms');
ALTER TABLE users ADD COLUMN notify_channel notify_channel NOT NULL DEFAULT 'email';
