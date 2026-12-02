CREATE TABLE offline_mutation (
    account_id CHAR(36) NOT NULL,
    operation_id CHAR(36) NOT NULL,
    fingerprint CHAR(64) NOT NULL,
    receipt JSON NULL,
    PRIMARY KEY (account_id, operation_id)
) ENGINE=InnoDB;
