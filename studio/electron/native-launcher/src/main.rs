//! Apply Studio VM capacity before Electron creates its main isolate.
#![forbid(unsafe_code)]
#![cfg_attr(target_os = "windows", windows_subsystem = "windows")]

use std::{
    env,
    ffi::OsString,
    path::{Path, PathBuf},
    process::{Command, ExitCode, Stdio},
};

const NURSERY_FLAG: &str = "--max-semi-space-size=4";
#[cfg(target_os = "windows")]
const RUNTIME_NAME: &str = "AI Game Studio Runtime.exe";
#[cfg(not(target_os = "windows"))]
const RUNTIME_NAME: &str = "AI Game Studio Runtime";

#[derive(Debug)]
struct Launch {
    runtime: PathBuf,
    entry: Option<PathBuf>,
    arguments: Vec<OsString>,
}

fn specification(
    executable: &Path,
    arguments: &[OsString],
    development: bool,
) -> Result<Launch, &'static str> {
    let (runtime, entry, forwarded) = if arguments.first().is_some_and(|v| v == "--development") {
        if !development {
            return Err("STUDIO_LAUNCH_DEVELOPMENT_DISABLED");
        }
        if arguments.len() < 3 {
            return Err("STUDIO_LAUNCH_DEVELOPMENT_ARGUMENTS");
        }
        let runtime = PathBuf::from(&arguments[1]);
        let entry = PathBuf::from(&arguments[2]);
        if !runtime.is_absolute() || !entry.is_absolute() {
            return Err("STUDIO_LAUNCH_ABSOLUTE_PATH_REQUIRED");
        }
        (runtime, Some(entry), &arguments[3..])
    } else {
        let parent = executable.parent().ok_or("STUDIO_LAUNCH_LOCATION")?;
        (parent.join(RUNTIME_NAME), None, arguments)
    };
    let mut flags = OsString::new();
    let mut remaining = Vec::new();
    let mut args = forwarded.iter();
    while let Some(arg) = args.next() {
        if arg == "--" {
            remaining.push(arg.clone());
            remaining.extend(args.cloned());
            break;
        }
        if arg == "--js-flags" {
            flags.push(args.next().ok_or("STUDIO_LAUNCH_JS_FLAGS_VALUE")?);
            flags.push(" ");
        } else if let Some(value) = arg.to_str().and_then(|a| a.strip_prefix("--js-flags=")) {
            flags.push(value);
            flags.push(" ");
        } else if arg.as_encoded_bytes().starts_with(b"--js-flags=") {
            return Err("STUDIO_LAUNCH_JS_FLAGS_ENCODING");
        } else {
            remaining.push(arg.clone());
        }
    }
    flags.push(NURSERY_FLAG);
    let mut policy = OsString::from("--js-flags=");
    policy.push(flags);
    let mut child_args = vec![policy];
    if let Some(path) = &entry {
        child_args.push(path.as_os_str().to_owned());
    }
    child_args.extend(remaining);
    Ok(Launch {
        runtime,
        entry,
        arguments: child_args,
    })
}

fn failure(code: &str, native: Option<i32>) -> ExitCode {
    // Codes are static, addresses stay internal, and no inherited environment
    // or unescaped OS error text is written into this JSON receipt.
    eprintln!(
        "{{\"version\":\"studio-launch-error/1\",\"code\":\"{code}\",\"nativeCode\":{}}}",
        native.map_or_else(|| "null".to_owned(), |n| n.to_string())
    );
    ExitCode::FAILURE
}

fn main() -> ExitCode {
    let executable = match env::current_exe() {
        Ok(path) => path,
        Err(error) => return failure("STUDIO_LAUNCH_LOCATION", error.raw_os_error()),
    };
    let spec = match specification(
        &executable,
        &env::args_os().skip(1).collect::<Vec<_>>(),
        cfg!(debug_assertions),
    ) {
        Ok(value) => value,
        Err(code) => return failure(code, None),
    };
    if !spec.runtime.is_file() {
        return failure("STUDIO_LAUNCH_RUNTIME_MISSING", None);
    }
    if spec.entry.as_ref().is_some_and(|path| !path.is_file()) {
        return failure("STUDIO_LAUNCH_ENTRY_MISSING", None);
    }
    match Command::new(&spec.runtime)
        .args(&spec.arguments)
        .env_remove("ELECTRON_RUN_AS_NODE")
        .env(
            "AIGAME_STUDIO_BOOTSTRAP_PID",
            std::process::id().to_string(),
        )
        .stdin(Stdio::inherit())
        .stdout(Stdio::inherit())
        .stderr(Stdio::inherit())
        .status()
    {
        Ok(status) if status.success() => ExitCode::SUCCESS,
        Ok(status) => {
            ExitCode::from(u8::try_from(status.code().unwrap_or(1).clamp(1, 255)).unwrap_or(1))
        }
        Err(error) => failure("STUDIO_LAUNCH_RUNTIME_FAILED", error.raw_os_error()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::ffi::OsStr;

    fn args(values: &[&str]) -> Vec<OsString> {
        values.iter().map(OsString::from).collect()
    }

    #[test]
    fn installed_layout_is_sibling_without_entry_override() {
        let exe = env::current_dir()
            .unwrap()
            .join("Studio Folder/AI Game Studio.exe");
        let result =
            specification(&exe, &args(&["项目 file.aigame", "--example=value"]), false).unwrap();
        assert_eq!(result.runtime, exe.parent().unwrap().join(RUNTIME_NAME));
        assert!(result.entry.is_none());
        assert_eq!(
            result.arguments,
            args(&[
                "--js-flags=--max-semi-space-size=4",
                "项目 file.aigame",
                "--example=value"
            ])
        );
    }

    #[test]
    fn merges_flags_with_policy_last_preserves_argument_boundary() {
        let exe = Path::new("studio.exe");
        let input = args(&[
            "--js-flags=--stack-trace-limit=12",
            "a b",
            "--js-flags",
            "--max_semi_space_size=64",
            "--",
            "--js-flags=data",
        ]);
        let result = specification(exe, &input, false).unwrap();
        assert_eq!(
            result.arguments,
            args(&[
                "--js-flags=--stack-trace-limit=12 --max_semi_space_size=64 --max-semi-space-size=4",
                "a b",
                "--",
                "--js-flags=data"
            ])
        );
    }

    #[test]
    fn rejects_missing_flag_value_and_incomplete_development_paths() {
        let exe = Path::new("studio.exe");
        assert_eq!(
            specification(exe, &args(&["--js-flags"]), true).unwrap_err(),
            "STUDIO_LAUNCH_JS_FLAGS_VALUE"
        );
        assert_eq!(
            specification(exe, &args(&["--development", "runtime"]), true).unwrap_err(),
            "STUDIO_LAUNCH_DEVELOPMENT_ARGUMENTS"
        );
        assert_eq!(
            specification(exe, &args(&["--development", "relative", "entry"]), true).unwrap_err(),
            "STUDIO_LAUNCH_ABSOLUTE_PATH_REQUIRED"
        );
        assert_eq!(
            specification(exe, &args(&["--development"]), false).unwrap_err(),
            "STUDIO_LAUNCH_DEVELOPMENT_DISABLED"
        );
    }

    #[test]
    fn explicit_development_entry_keeps_unicode_and_spaces() {
        let root = env::current_dir().unwrap();
        let runtime = root.join("运行时 folder/electron.exe");
        let entry = root.join("应用 folder/main.mjs");
        let input = vec![
            OsString::from("--development"),
            runtime.clone().into_os_string(),
            entry.clone().into_os_string(),
            OsString::from("value \"quoted\""),
        ];
        let result = specification(&root.join("studio.exe"), &input, true).unwrap();
        assert_eq!(result.runtime, runtime);
        assert_eq!(result.entry.as_deref(), Some(entry.as_path()));
        assert_eq!(result.arguments[1], entry.as_os_str());
        assert_eq!(result.arguments[2], OsStr::new("value \"quoted\""));
    }
}
