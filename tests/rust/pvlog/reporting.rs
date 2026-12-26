use pvlog::reporting;
use pvlog_domain::SystemId;

#[test]
fn seasonal_report_groups_daily_energy_and_ignores_missing_values() {
    let response = reporting::seasonal_response(
        SystemId::new(),
        &[
            ("2026-01-10".to_owned(), Some(1_000)),
            ("2026-02-10".to_owned(), Some(3_000)),
            ("2026-04-10".to_owned(), Some(5_000)),
            ("2026-07-10".to_owned(), None),
        ],
    );

    assert_eq!(response.seasons[0].generation_energy_wh, 4_000);
    assert_eq!(response.seasons[0].measured_days, 2);
    assert_eq!(response.seasons[0].average_daily_energy_wh, 2_000);
    assert_eq!(response.seasons[1].generation_energy_wh, 5_000);
    assert_eq!(response.seasons[2].measured_days, 0);
}

#[test]
fn seasonal_report_lists_every_measured_month_with_its_year() {
    let response = reporting::seasonal_response(
        SystemId::new(),
        &[
            ("2025-12-30".to_owned(), Some(700)),
            ("2025-12-31".to_owned(), None),
            ("2026-01-01".to_owned(), Some(1_000)),
            ("2026-01-02".to_owned(), Some(3_000)),
            ("2026-12-01".to_owned(), Some(900)),
            ("2026-12-02".to_owned(), None),
        ],
    );

    assert_eq!(
        response
            .months
            .iter()
            .map(|month| (
                month.year,
                month.month,
                month.generation_energy_wh,
                month.measured_days
            ))
            .collect::<Vec<_>>(),
        vec![(2025, 12, 700, 1), (2026, 1, 4_000, 2), (2026, 12, 900, 1)]
    );
    assert_eq!(response.first_measured_date.as_deref(), Some("2025-12-30"));
    assert_eq!(response.last_measured_date.as_deref(), Some("2026-12-01"));
}

#[test]
fn seasonal_report_without_values_has_no_measured_dates() {
    let response = reporting::seasonal_response(SystemId::new(), &[]);

    assert_eq!(response.months, []);
    assert_eq!(response.first_measured_date, None);
    assert_eq!(response.last_measured_date, None);
}
