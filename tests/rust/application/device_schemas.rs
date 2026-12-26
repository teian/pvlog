//! Device-schema registry, matching, mapping and validation contracts.

use std::error::Error;

use pvlog_application::IngestDeviceValues;
use pvlog_application::{
    DeviceSchemaRegistry, find_matching_schema, mapped_device_readings, mapped_status_state,
    schema_mapping_for_key, schema_mapping_for_target_key, validate_device_schema_with_scheme,
};
use pvlog_domain::{
    DeviceSchema, DeviceSchemaAttributes, DeviceSchemaId, DeviceSchemaKind, DeviceSchemaMapping,
    DeviceSchemaSource, DeviceSchemaStatusLabel, OperatingState,
};

#[test]
fn bundled_schemas_parse_and_match_models() -> Result<(), Box<dyn Error>> {
    let registry = DeviceSchemaRegistry::bundled()?;
    assert!(registry.schemas().count() >= 17);
    assert!(
        registry
            .get(&DeviceSchemaId("fronius-symo-gen24-10-0".to_owned()))
            .is_some()
    );
    assert!(
        registry
            .match_device(
                DeviceSchemaKind::Inverter,
                Some("Fronius"),
                Some("Symo GEN24 10.0")
            )
            .is_some()
    );
    assert!(
        registry
            .match_device(DeviceSchemaKind::Inverter, None, Some("SB 5000TL HC"))
            .is_some()
    );
    assert!(
        registry
            .match_device(
                DeviceSchemaKind::Inverter,
                Some("GoodWe"),
                Some("Symo GEN24 10.0")
            )
            .is_none()
    );
    assert!(
        registry
            .match_device(
                DeviceSchemaKind::Battery,
                Some("BYD"),
                Some("Battery-Box Premium HVL 10.2")
            )
            .is_some()
    );
    assert!(
        registry
            .match_device(
                DeviceSchemaKind::SolarModule,
                Some("JA Solar"),
                Some("JAM54D40-450/LB")
            )
            .is_some()
    );
    Ok(())
}

fn custom_schema() -> DeviceSchema {
    DeviceSchema {
        id: DeviceSchemaId("test-inverter".to_owned()),
        kind: DeviceSchemaKind::Inverter,
        manufacturer: "Test".to_owned(),
        model: "Model 1".to_owned(),
        model_aliases: Vec::new(),
        revision: "1".to_owned(),
        source: DeviceSchemaSource::User,
        description: None,
        catalog_entry_id: None,
        attributes: DeviceSchemaAttributes::default(),
        mappings: vec![
            DeviceSchemaMapping {
                source_key: "inv.{serial}.x.pac".to_owned(),
                target_key: "inv.{serial}.ac.power".to_owned(),
                display_name: Some("AC power".to_owned()),
                data_type: "integer".to_owned(),
                unit: "W".to_owned(),
                scale: 0,
                aggregation: "mean".to_owned(),
                target_kind: "inverter".to_owned(),
                status_labels: Vec::new(),
            },
            DeviceSchemaMapping {
                source_key: "inv.{serial}.status".to_owned(),
                target_key: "inv.{serial}.status".to_owned(),
                display_name: Some("Status".to_owned()),
                data_type: "integer".to_owned(),
                unit: "code".to_owned(),
                scale: 0,
                aggregation: "last".to_owned(),
                target_kind: "inverter".to_owned(),
                status_labels: vec![DeviceSchemaStatusLabel {
                    code: 7,
                    label: "Running".to_owned(),
                    state: Some("running".to_owned()),
                }],
            },
            DeviceSchemaMapping {
                source_key: "inv.{serial}.mppt.{tracker}.power".to_owned(),
                target_key: "inv.{serial}.mppt.{tracker}.power".to_owned(),
                display_name: None,
                data_type: "integer".to_owned(),
                unit: "W".to_owned(),
                scale: 0,
                aggregation: "mean".to_owned(),
                target_kind: "tracker".to_owned(),
                status_labels: Vec::new(),
            },
        ],
        created_at_epoch_millis: None,
        updated_at_epoch_millis: None,
        version: 1,
    }
}

#[test]
fn schema_maps_source_key_and_derives_state() -> Result<(), Box<dyn Error>> {
    let schema = custom_schema();
    validate_device_schema_with_scheme(&schema).map_err(|violation| violation.reason)?;
    let (mapping, target) =
        schema_mapping_for_key(&schema, "inv.SN1.x.pac").ok_or("source key not mapped")?;
    assert_eq!(mapping.target_key, "inv.{serial}.ac.power");
    assert_eq!(target, "inv.SN1.ac.power");
    assert_eq!(
        schema_mapping_for_target_key(&schema, "inv.SN1.mppt.2.power")
            .map(|mapping| mapping.target_kind.as_str()),
        Some("tracker")
    );
    let mapping = schema_mapping_for_target_key(&schema, "inv.SN1.status").ok_or("no status")?;
    assert_eq!(
        mapped_status_state(mapping, 7),
        Some(OperatingState::Running)
    );

    let device = IngestDeviceValues {
        id: "SN1".to_owned(),
        status_code: Some(7),
        ..IngestDeviceValues::default()
    };
    let readings = mapped_device_readings(&device, Some(&schema));
    assert!(
        readings
            .iter()
            .any(|(key, reading, _)| key == "inv.SN1.state"
                && reading.value.and_then(|value| value.at_scale(0))
                    == Some(OperatingState::Running.code()))
    );
    assert!(
        readings
            .iter()
            .any(|(key, reading, _)| key == "inv.SN1.status"
                && reading.value.and_then(|value| value.at_scale(0)) == Some(7))
    );
    Ok(())
}

#[test]
fn invalid_mapping_typing_is_rejected() -> Result<(), Box<dyn Error>> {
    let mut schema = DeviceSchemaRegistry::bundled()?
        .get(&DeviceSchemaId("fronius-symo-gen24-10-0".to_owned()))
        .cloned()
        .ok_or("fronius schema missing")?;
    schema.mappings[0].unit = "kW".to_owned();
    let reason = validate_device_schema_with_scheme(&schema)
        .err()
        .map(|violation| violation.reason);
    assert_eq!(reason, Some("mapping_typing_mismatch"));
    Ok(())
}

#[test]
fn user_schema_shadows_system_schema_in_matching() -> Result<(), Box<dyn Error>> {
    let registry = DeviceSchemaRegistry::bundled()?;
    let system = registry
        .get(&DeviceSchemaId("fronius-symo-gen24-10-0".to_owned()))
        .cloned()
        .ok_or("fronius schema missing")?;
    let mut user = system;
    user.source = DeviceSchemaSource::User;
    user.description = Some("customized".to_owned());
    let users = [user];
    let matched = find_matching_schema(
        &registry,
        &users,
        DeviceSchemaKind::Inverter,
        Some("Fronius"),
        Some("Symo GEN24 10.0"),
    )
    .ok_or("no match")?;
    assert_eq!(matched.source, DeviceSchemaSource::User);
    assert_eq!(matched.description.as_deref(), Some("customized"));
    Ok(())
}
