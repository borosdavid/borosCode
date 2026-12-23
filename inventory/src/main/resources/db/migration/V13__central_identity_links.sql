CREATE TABLE app_central_identity (
 account_id CHAR(36) NOT NULL PRIMARY KEY,
 issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 subject VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 UNIQUE KEY uq_central_identity (issuer, subject),
 CONSTRAINT fk_central_identity_account FOREIGN KEY (account_id) REFERENCES app_account(id)
);
