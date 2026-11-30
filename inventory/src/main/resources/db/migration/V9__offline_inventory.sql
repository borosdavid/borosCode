CREATE TABLE offline_revision (
    singleton TINYINT PRIMARY KEY,
    revision BIGINT NOT NULL,
    token CHAR(36) NOT NULL
) ENGINE=InnoDB;
INSERT INTO offline_revision VALUES (1, 0, UUID());

CREATE TABLE offline_change (
    revision BIGINT PRIMARY KEY,
    token CHAR(36) NOT NULL,
    item_id CHAR(36)
) ENGINE=InnoDB;
INSERT INTO offline_change (revision, token)
    SELECT revision, token FROM offline_revision WHERE singleton = 1;
