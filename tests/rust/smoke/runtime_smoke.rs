//! Process-level smoke tests for the supported persistence topologies.

use std::{
    error::Error,
    io::{Read as _, Write as _},
    net::{SocketAddr, TcpListener, TcpStream},
    path::Path,
    process::{Child, Command, Stdio},
    thread,
    time::{Duration, Instant},
};

use tempfile::TempDir;

const SESSION_SECRET: &str = "test-session-secret-with-at-least-32-bytes";
const ENCRYPTION_KEY: &str = "test-encryption-key-with-at-least-32-bytes";

#[test]
fn sqlite_server_and_worker_boot_with_an_empty_systems_directory() -> Result<(), Box<dyn Error>> {
    let directory = TempDir::new()?;
    let management_path = directory.path().join("management.sqlite3");
    let systems_dir = directory.path().join("systems");
    std::fs::create_dir_all(&systems_dir)?;

    let settings = [
        ("PVLOG_DATABASE__BACKEND", "sqlite"),
        (
            "PVLOG_DATABASE__SQLITE__MANAGEMENT_PATH",
            path_text(&management_path)?,
        ),
        (
            "PVLOG_DATABASE__SQLITE__SYSTEMS_DIR",
            path_text(&systems_dir)?,
        ),
    ];

    run_migrations(&settings)?;
    run_worker(&settings)?;
    run_server(&settings)?;

    // A fresh instance has its management database and no system database yet.
    assert!(management_path.is_file());
    let system_files = std::fs::read_dir(&systems_dir)?
        .filter_map(Result::ok)
        .filter(|entry| entry.path().extension().is_some_and(|ext| ext == "sqlite3"))
        .count();
    assert_eq!(system_files, 0);
    Ok(())
}

#[test]
fn postgres_server_and_worker_boot_when_test_database_is_available() -> Result<(), Box<dyn Error>> {
    let Ok(url) = std::env::var("TEST_POSTGRES_URL") else {
        return Ok(());
    };
    let settings = [
        ("PVLOG_DATABASE__BACKEND", "postgres"),
        ("PVLOG_DATABASE__POSTGRES__URL", url.as_str()),
    ];

    run_migrations(&settings)?;
    run_worker(&settings)?;
    run_server(&settings)?;
    Ok(())
}

#[test]
fn server_refuses_pending_migrations_and_says_what_to_run() -> Result<(), Box<dyn Error>> {
    let directory = TempDir::new()?;
    let management_path = directory.path().join("management.sqlite3");
    let systems_dir = directory.path().join("systems");
    std::fs::create_dir_all(&systems_dir)?;
    let settings = [
        ("PVLOG_DATABASE__BACKEND", "sqlite"),
        (
            "PVLOG_DATABASE__SQLITE__MANAGEMENT_PATH",
            path_text(&management_path)?,
        ),
        (
            "PVLOG_DATABASE__SQLITE__SYSTEMS_DIR",
            path_text(&systems_dir)?,
        ),
    ];
    let output = configured_command(&settings).arg("server").output()?;
    assert!(!output.status.success());
    let stderr = String::from_utf8_lossy(&output.stderr);
    assert!(
        stderr.contains("incompatible with this release"),
        "{stderr}"
    );
    assert!(stderr.contains("sqlite-management: 0001"), "{stderr}");
    assert!(stderr.contains("(pending)"), "{stderr}");
    assert!(stderr.contains("pvlog migrate apply"), "{stderr}");
    Ok(())
}

#[test]
fn dotenv_and_toml_configuration_are_loaded_together() -> Result<(), Box<dyn Error>> {
    let directory = TempDir::new()?;
    let management_path = directory.path().join("from-dotenv.sqlite3");
    let systems_dir = directory.path().join("from-toml-systems");
    std::fs::create_dir_all(&systems_dir)?;
    std::fs::write(
        directory.path().join(".env"),
        format!(
            "PVLOG_ENVIRONMENT=test\n\
             PVLOG_SECURITY__SESSION_SECRET={SESSION_SECRET}\n\
             PVLOG_SECURITY__CREDENTIAL_ENCRYPTION_KEY={ENCRYPTION_KEY}\n\
             PVLOG_DATABASE__SQLITE__MANAGEMENT_PATH={}\n",
            management_path.display()
        ),
    )?;
    std::fs::write(
        directory.path().join("pvlog.toml"),
        format!(
            "[database]\nbackend = \"sqlite\"\n\
             [database.sqlite]\nsystems_dir = \"{}\"\n",
            toml_path(&systems_dir)
        ),
    )?;

    let status = Command::new(env!("CARGO_BIN_EXE_pvlog"))
        .current_dir(directory.path())
        .env_clear()
        .args(["migrate", "apply"])
        .stdout(Stdio::null())
        .status()?;

    assert!(status.success());
    assert!(management_path.is_file());
    Ok(())
}

#[test]
fn forecast_recalculation_dry_run_is_deterministic_and_bounded() -> Result<(), Box<dyn Error>> {
    let arguments = [
        "forecast",
        "recalculate",
        "--account-id",
        "019505c8-7c85-7f0b-9bc3-2a3c4d5e6f70",
        "--system-id",
        "019505c8-7c85-7f0b-9bc3-2a3c4d5e6f71",
        "--start-epoch-millis",
        "1780000000000",
        "--end-epoch-millis",
        "1780086400000",
        "--dry-run",
    ];
    let first = configured_command(&[]).args(arguments).output()?;
    let second = configured_command(&[]).args(arguments).output()?;
    assert!(first.status.success());
    assert_eq!(first.stdout, second.stdout);
    let body: serde_json::Value = serde_json::from_slice(&first.stdout)?;
    assert_eq!(
        body["state"].as_str().unwrap_or_default().split(':').next(),
        Some("dry_run")
    );

    let invalid = configured_command(&[])
        .args([
            "forecast",
            "recalculate",
            "--account-id",
            "019505c8-7c85-7f0b-9bc3-2a3c4d5e6f70",
            "--system-id",
            "019505c8-7c85-7f0b-9bc3-2a3c4d5e6f71",
            "--start-epoch-millis",
            "1780000000000",
            "--end-epoch-millis",
            "1811705600001",
            "--dry-run",
        ])
        .output()?;
    assert!(!invalid.status.success());
    Ok(())
}

fn run_migrations(settings: &[(&str, &str)]) -> Result<(), Box<dyn Error>> {
    for action in ["plan", "apply", "status"] {
        let status = configured_command(settings)
            .args(["migrate", "--json", action])
            .stdout(Stdio::null())
            .status()?;
        if !status.success() {
            return Err(format!("migration {action} exited with {status}").into());
        }
    }
    Ok(())
}

fn run_worker(settings: &[(&str, &str)]) -> Result<(), Box<dyn Error>> {
    let status = configured_command(settings)
        .args(["worker", "--once"])
        .status()?;
    if status.success() {
        Ok(())
    } else {
        Err(format!("worker exited with {status}").into())
    }
}

fn run_server(settings: &[(&str, &str)]) -> Result<(), Box<dyn Error>> {
    let address = available_address()?;
    let mut child = configured_command(settings)
        .env("PVLOG_HTTP__BIND", address.to_string())
        .arg("server")
        .stdout(Stdio::null())
        .spawn()?;

    let result = wait_for_liveness(&mut child, address);
    let _kill_result = child.kill();
    let _wait_result = child.wait();
    result
}

fn configured_command(settings: &[(&str, &str)]) -> Command {
    let mut command = Command::new(env!("CARGO_BIN_EXE_pvlog"));
    command
        .env("PVLOG_ENVIRONMENT", "test")
        .env("PVLOG_SECURITY__SESSION_SECRET", SESSION_SECRET)
        .env("PVLOG_SECURITY__CREDENTIAL_ENCRYPTION_KEY", ENCRYPTION_KEY)
        .env_remove("PVLOG_DATABASE__POSTGRES__URL")
        .envs(settings.iter().copied());
    command
}

fn wait_for_liveness(child: &mut Child, address: SocketAddr) -> Result<(), Box<dyn Error>> {
    let deadline = Instant::now() + Duration::from_secs(15);
    loop {
        if let Some(status) = child.try_wait()? {
            return Err(format!("server exited before becoming ready: {status}").into());
        }
        if let Ok(mut stream) = TcpStream::connect_timeout(&address, Duration::from_millis(200)) {
            stream.write_all(
                b"GET /api/v1/health/live HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n",
            )?;
            let mut response = String::new();
            stream.read_to_string(&mut response)?;
            if response.starts_with("HTTP/1.1 200") && response.contains("\"status\":\"ok\"") {
                return Ok(());
            }
        }
        if Instant::now() >= deadline {
            return Err("server liveness endpoint did not become ready within 15 seconds".into());
        }
        thread::sleep(Duration::from_millis(100));
    }
}

fn available_address() -> Result<SocketAddr, Box<dyn Error>> {
    let listener = TcpListener::bind(("127.0.0.1", 0))?;
    Ok(listener.local_addr()?)
}

fn path_text(path: &Path) -> Result<&str, Box<dyn Error>> {
    path.to_str()
        .ok_or_else(|| format!("test path is not valid UTF-8: {}", path.display()).into())
}

fn toml_path(path: &Path) -> String {
    path.to_string_lossy().replace('\\', "\\\\")
}
