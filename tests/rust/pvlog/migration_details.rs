use pvlog_storage::{DatabaseMigrationStatus, MigrationKind, MigrationState, MigrationStatusEntry};

#[test]
fn incompatible_details_advise_apply_only_for_pending_migrations() {
    let status = DatabaseMigrationStatus {
        database: "sqlite-management".to_owned(),
        kind: MigrationKind::SqliteManagement,
        current_version: Some(31),
        target_version: Some(32),
        compatible: false,
        migrations: vec![MigrationStatusEntry {
            version: 32,
            description: "new migration".to_owned(),
            checksum: "00".to_owned(),
            state: MigrationState::Pending,
        }],
    };
    let details = pvlog::migration_cli::incompatible_details(&[status]);
    assert!(details.to_string().contains("Run `pvlog migrate apply`"));
}
