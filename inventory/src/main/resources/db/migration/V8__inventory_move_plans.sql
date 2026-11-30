ALTER TABLE calendar_event
 ADD COLUMN move_origin_id CHAR(36),
 ADD COLUMN move_destination_id CHAR(36),
 ADD COLUMN move_started BOOLEAN NOT NULL DEFAULT FALSE,
 ADD FOREIGN KEY (move_origin_id) REFERENCES location(id) ON DELETE RESTRICT,
 ADD FOREIGN KEY (move_destination_id) REFERENCES location(id) ON DELETE RESTRICT;

ALTER TABLE calendar_event_item
 ADD COLUMN added_after_close BOOLEAN NOT NULL DEFAULT FALSE;
