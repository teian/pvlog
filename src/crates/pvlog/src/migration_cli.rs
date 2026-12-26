//! Migration diagnostics shared by the CLI and tests.

use pvlog_storage::{DatabaseMigrationStatus, IncompatibleSchemaDetails};

/// Builds the incompatible-schema advice shown by `pvlog migrate` commands.
#[must_use]
pub fn incompatible_details(statuses: &[DatabaseMigrationStatus]) -> IncompatibleSchemaDetails {
    IncompatibleSchemaDetails {
        databases: statuses
            .iter()
            .filter(|status| !status.compatible)
            .map(pvlog_storage::IncompatibleDatabase::from)
            .collect(),
        legacy_split_pending: false,
    }
}
