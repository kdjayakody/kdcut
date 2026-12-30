#![no_main]

use libfuzzer_sys::fuzz_target;

fuzz_target!(|data: &[u8]| {
    if let Ok(text) = std::str::from_utf8(data) {
        let _ = kdcut_core::parse_snapshot_json(text);
        let _ = kdcut_core::apply_command_json("{\"clips\":[]}", text);
        let _ = kdcut_core::query_json("{\"clips\":[]}", text);
    }
});
