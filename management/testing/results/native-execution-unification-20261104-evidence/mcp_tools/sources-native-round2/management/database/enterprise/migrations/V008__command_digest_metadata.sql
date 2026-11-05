-- Old digests remain intact. Legacy metadata is registered only from verified deployment evidence.
alter table enterprise_command
    add column command_hash_key_id varchar(64),
    add column hash_algorithm varchar(32),
    add column canonical_version varchar(64),
    add constraint enterprise_command_digest_metadata_check check (
        (command_hash_key_id is null and hash_algorithm is null and canonical_version is null)
        or (command_hash_key_id is not null and length(command_hash_key_id) > 0
            and hash_algorithm is not null and length(hash_algorithm) > 0
            and canonical_version is not null and length(canonical_version) > 0)
    );

alter table enterprise_command_claim
    add column command_hash_key_id varchar(64),
    add column hash_algorithm varchar(32),
    add column canonical_version varchar(64),
    add constraint enterprise_claim_digest_metadata_check check (
        (command_hash_key_id is null and hash_algorithm is null and canonical_version is null)
        or (command_hash_key_id is not null and length(command_hash_key_id) > 0
            and hash_algorithm is not null and length(hash_algorithm) > 0
            and canonical_version is not null and length(canonical_version) > 0)
    );
