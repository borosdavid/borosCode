CREATE TABLE lakb_template (
    id CHAR(36) NOT NULL,
    owner_id CHAR(36) NOT NULL,
    document JSON NOT NULL,
    PRIMARY KEY (id, owner_id),
    INDEX lakb_template_owner (owner_id),
    CONSTRAINT lakb_template_owner_fk FOREIGN KEY (owner_id) REFERENCES app_account(id)
) ENGINE=InnoDB;
