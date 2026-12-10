CREATE TABLE lakb_project (
    id CHAR(36) NOT NULL,
    owner_id CHAR(36) NOT NULL,
    creation_key CHAR(36) NOT NULL,
    name VARCHAR(80) NOT NULL,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    revision BIGINT NOT NULL DEFAULT 1,
    last_request_id CHAR(36) NOT NULL,
    last_request_hash CHAR(64) NOT NULL,
    PRIMARY KEY (id),
    UNIQUE KEY lakb_project_creation (owner_id, creation_key),
    INDEX lakb_project_owner_updated (owner_id, updated_at, id),
    CONSTRAINT lakb_project_owner_fk FOREIGN KEY (owner_id) REFERENCES app_account(id)
) ENGINE=InnoDB;

CREATE TABLE lakb_plan (
    project_id CHAR(36) NOT NULL,
    schema_version SMALLINT NOT NULL,
    document JSON NOT NULL,
    PRIMARY KEY (project_id),
    CONSTRAINT lakb_plan_project_fk FOREIGN KEY (project_id) REFERENCES lakb_project(id) ON DELETE CASCADE
) ENGINE=InnoDB;
