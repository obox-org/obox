use std::env;
use std::path::PathBuf;

/// Configures Cargo & PyO3 to link against the embedded `python/3.14t` runtime.
fn main() {
    let manifest_dir = PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap_or_default());
    let embed_py_dir = manifest_dir
        .join("..")
        .join("..")
        .join("python")
        .join("3.14t");

    println!("cargo:rerun-if-changed=build.rs");
    println!("cargo:rerun-if-changed=src/lib.rs");
    println!("cargo:rerun-if-env-changed=PYO3_PYTHON");

    if embed_py_dir.exists() {
        println!(
            "cargo:rustc-link-search=native={}",
            embed_py_dir.display()
        );
        let libs_subdir = embed_py_dir.join("libs");
        if libs_subdir.exists() {
            println!("cargo:rustc-link-search=native={}", libs_subdir.display());
        }
        println!(
            "cargo:rustc-env=OBOX_EMBED_PYTHON_DIR={}",
            embed_py_dir.display()
        );
    }

    if env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        println!("cargo:rustc-cdylib-link-arg=-undefined");
        println!("cargo:rustc-cdylib-link-arg=dynamic_lookup");
    }

    pyo3_build_config::use_pyo3_cfgs();
}
