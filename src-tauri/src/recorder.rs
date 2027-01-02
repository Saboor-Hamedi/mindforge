//! Native Rust IDE window recorder powered by `ffmpeg` (zero browser permission modals).
//!
//! Architecture & Reliability Guarantees:
//! - Crash-proof live segments: every running segment records to Matroska (`.mkv`) with
//!   identical stream layout (`-map 0:v:0 -map 1:a:0`, CFR `-r <fps>`, 48 kHz stereo AAC).
//!   Even if `ffmpeg` is killed or the system loses power, `.mkv` segments stay readable.
//! - Seamless Pause / Resume & live mid-recording Mic Mute / Unmute:
//!   - Muted segments use `anullsrc=r=48000:cl=stereo` so audio parameters never change.
//!   - Stop merges all segments via fast lossless `-f concat -c copy -movflags +faststart`
//!     into a clean `.mp4`, with an automatic re-encode fallback if stream-copy ever fails.
//! - Studio Voice DSP Chain (when Denoise is on):
//!   `aresample=48000,highpass=f=80,lowpass=f=14000,afftdn=nr=6:nf=-40:tn=0,
//!    equalizer=f=3000:t=q:w=1.4:g=2,acompressor=threshold=-18dB:ratio=2.5:attack=10:release=120:makeup=2,
//!    volume=<0..3.0>,alimiter=limit=0.95:attack=5:release=50`
//! - Auto-saves directly to the configured folder (default: `Videos/MindForge` on Windows/Linux,
//!   `Movies/MindForge` on macOS) with byte-by-byte progress events (`mindforge:recorder-progress`).

use serde::{Deserialize, Serialize};
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, State, Window};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x08000000;

fn hidden_ffmpeg() -> Command {
    #[allow(unused_mut)]
    let mut cmd = Command::new("ffmpeg");
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);
    cmd
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecorderProgressEvent {
    pub phase: String, // "finalizing" | "saving" | "saved" | "cancelled" | "error"
    pub percent: u8,
    pub message: String,
    pub path: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartNativeRecorderArgs {
    pub include_mic: bool,
    pub noise_removal: bool,
    pub volume_percent: u32,
    pub fps: Option<u32>,
    pub audio_device: Option<String>,
}

struct WindowGeometry {
    x: i32,
    y: i32,
    w: u32,
    h: u32,
}

struct ActiveSession {
    session_id: String,
    current_child: Option<Child>,
    current_part: Option<PathBuf>,
    current_log: Option<PathBuf>,
    parts: Vec<PathBuf>,
    paused: bool,
    args: StartNativeRecorderArgs,
    geom: WindowGeometry,
}

#[derive(Default)]
pub struct RecorderState {
    active: Mutex<Option<ActiveSession>>,
}

fn cleanup_file(path: &Path) {
    let _ = fs::remove_file(path);
}

fn cleanup_parts(parts: &[PathBuf], current: Option<&PathBuf>, log: Option<&PathBuf>) {
    for p in parts {
        cleanup_file(p);
    }
    if let Some(c) = current {
        cleanup_file(c);
    }
    if let Some(l) = log {
        cleanup_file(l);
    }
}

fn read_short_log(log_path: Option<&Path>) -> String {
    let Some(p) = log_path else {
        return String::new();
    };
    let Ok(raw) = fs::read_to_string(p) else {
        return String::new();
    };
    let last_line = raw
        .lines()
        .map(|l| l.trim())
        .filter(|l| !l.is_empty())
        .last()
        .unwrap_or("");
    last_line.chars().take(80).collect()
}

/// Gracefully asks `ffmpeg` to flush and close the Matroska container (`q\n`),
/// falling back to `kill()` if it takes longer than `timeout_secs`.
fn finalize_child(mut child: Child, timeout_secs: u64) {
    if let Some(mut stdin) = child.stdin.take() {
        let _ = stdin.write_all(b"q\n");
        let _ = stdin.flush();
    }
    let start = std::time::Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if start.elapsed() < Duration::from_secs(timeout_secs) => {
                std::thread::sleep(Duration::from_millis(25));
            }
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                break;
            }
        }
    }
}

impl RecorderState {
    /// Cleanly terminates any running `ffmpeg` capture on app exit and removes temp files.
    pub fn stop_on_exit(&self) {
        if let Ok(mut guard) = self.active.lock() {
            if let Some(mut session) = guard.take() {
                if let Some(child) = session.current_child.take() {
                    finalize_child(child, 2);
                }
                cleanup_parts(
                    &session.parts,
                    session.current_part.as_ref(),
                    session.current_log.as_ref(),
                );
            }
        }
    }
}

fn emit_progress(app: &AppHandle, phase: &str, percent: u8, message: &str, path: Option<String>) {
    let _ = app.emit(
        "mindforge:recorder-progress",
        RecorderProgressEvent {
            phase: phase.to_string(),
            percent: percent.min(100),
            message: message.to_string(),
            path,
        },
    );
}

fn timestamp_slug() -> String {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis().to_string())
        .unwrap_or_else(|_| "0".to_string())
}

/// Converts Unix epoch seconds to a clean `YYYY-MM-DD_HH-MM-SS` filename timestamp (zero extra crates).
fn readable_filename_timestamp() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    let days = secs.div_euclid(86_400);
    let day_secs = secs.rem_euclid(86_400);
    let hour = day_secs / 3600;
    let min = (day_secs % 3600) / 60;
    let sec = day_secs % 60;

    // Howard Hinnant's civil-from-days algorithm
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = if m <= 2 { y + 1 } else { y };

    format!("{year:04}-{m:02}-{d:02}_{hour:02}-{min:02}-{sec:02}")
}

/// Checks whether `ffmpeg` is available on `PATH` (cached after first positive check).
#[tauri::command]
pub fn recorder_is_available() -> bool {
    static FFMPEG_OK: OnceLock<bool> = OnceLock::new();
    if let Some(&cached) = FFMPEG_OK.get() {
        return cached;
    }
    let ok = hidden_ffmpeg()
        .arg("-version")
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map(|s| s.success())
        .unwrap_or(false);
    if ok {
        let _ = FFMPEG_OK.set(true);
    }
    ok
}

#[cfg(target_os = "windows")]
fn list_dshow_audio_devices() -> Vec<String> {
    let Ok(out) = hidden_ffmpeg()
        .args(["-hide_banner", "-list_devices", "true", "-f", "dshow", "-i", "dummy"])
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .output()
    else {
        return Vec::new();
    };
    let text = String::from_utf8_lossy(&out.stderr);
    let mut devices = Vec::new();
    for line in text.lines() {
        if line.contains("(audio)") {
            if let Some(start) = line.find('"') {
                if let Some(end) = line[start + 1..].find('"') {
                    let name = line[start + 1..start + 1 + end].trim();
                    if !name.is_empty() && !devices.iter().any(|d: &String| d == name) {
                        devices.push(name.to_string());
                    }
                }
            }
        }
    }
    devices
}

/// Lists connected microphone / headset audio inputs so the user can choose explicitly.
#[tauri::command]
pub fn recorder_list_audio_devices() -> Vec<String> {
    #[cfg(target_os = "windows")]
    {
        return list_dshow_audio_devices();
    }
    #[cfg(not(target_os = "windows"))]
    {
        Vec::new()
    }
}

#[cfg(target_os = "windows")]
fn pick_best_audio_device(requested: Option<&str>) -> Option<String> {
    let devices = list_dshow_audio_devices();
    if devices.is_empty() {
        return None;
    }
    if let Some(req) = requested.map(|s| s.trim()).filter(|s| !s.is_empty()) {
        if let Some(exact) = devices.iter().find(|d| d.eq_ignore_ascii_case(req)) {
            return Some(exact.clone());
        }
    }
    let preferred_keywords = [
        "headset",
        "headphone",
        "earphone",
        "airpods",
        "buds",
        "hands-free",
        "usb",
        "bluetooth",
    ];
    for kw in preferred_keywords {
        if let Some(found) = devices.iter().find(|d| d.to_ascii_lowercase().contains(kw)) {
            return Some(found.clone());
        }
    }
    devices.into_iter().next()
}

/// Clean, low-latency broadcast voice chain:
/// - `aresample=48000` (rock-steady pitch & pace, no lookahead stretch)
/// - When `noise_removal` is ON: gentle rumble/hiss filters, subtle static `afftdn` (no `tn=1`
///   noise-tracking that eats consonants), mild 3 kHz vocal clarity, and smooth speech compression
///   (zero multi-second `dynaudnorm` lookahead that swallows the start of speech)
/// - When `noise_removal` is OFF: pure transparent resample + gain + safety limiter
fn build_audio_filter(noise_removal: bool, volume_percent: u32) -> String {
    let clamped = volume_percent.min(300);
    let gain = (clamped as f32) / 100.0;
    let mut parts: Vec<String> = vec!["aresample=48000".to_string()];
    if noise_removal {
        parts.push("highpass=f=80".to_string());
        parts.push("lowpass=f=14000".to_string());
        parts.push("afftdn=nr=6:nf=-40:tn=0".to_string());
        parts.push("equalizer=f=3000:t=q:w=1.4:g=2.0".to_string());
        parts.push("acompressor=threshold=-18dB:ratio=2.5:attack=10:release=120:makeup=2".to_string());
    }
    parts.push(format!("volume={:.2}", gain));
    parts.push("alimiter=limit=0.95:attack=5:release=50".to_string());
    parts.join(",")
}

/// Ensures H.264 dimensions are even numbers (required by `yuv420p`).
fn make_even(v: u32) -> u32 {
    let clamped = v.max(64);
    if clamped % 2 == 0 {
        clamped
    } else {
        clamped - 1
    }
}

fn spawn_segment_inner(
    session_id: &str,
    part_idx: usize,
    args: &StartNativeRecorderArgs,
    geom: &WindowGeometry,
    allow_real_mic: bool,
) -> Result<(Child, PathBuf, PathBuf), String> {
    let fps = args.fps.unwrap_or(30).clamp(15, 60);
    let fps_str = fps.to_string();
    let temp_dir = std::env::temp_dir();
    let temp_path = temp_dir.join(format!("mindforge-rec-{session_id}-p{part_idx}.mkv"));
    let log_path = temp_dir.join(format!("mindforge-rec-{session_id}-p{part_idx}.log"));
    let log_file = File::create(&log_path)
        .map_err(|e| format!("Failed to create recorder log: {e}"))?;

    let mut cmd = hidden_ffmpeg();
    cmd.arg("-y").arg("-hide_banner").arg("-loglevel").arg("error");

    #[cfg(target_os = "windows")]
    {
        cmd.args([
            "-thread_queue_size",
            "1024",
            "-f",
            "gdigrab",
            "-framerate",
            &fps_str,
            "-offset_x",
            &geom.x.to_string(),
            "-offset_y",
            &geom.y.to_string(),
            "-video_size",
            &format!("{}x{}", geom.w, geom.h),
            "-draw_mouse",
            "1",
            "-i",
            "desktop",
        ]);

        let mut has_real_mic = false;
        let mut mic_filter: Option<String> = None;
        if allow_real_mic && args.include_mic {
            // Fast path: use the explicitly selected device without re-scanning all dshow devices.
            let requested = args
                .audio_device
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string);
            let chosen_mic = requested.or_else(|| pick_best_audio_device(None));
            if let Some(mic_name) = chosen_mic {
                cmd.args([
                    "-thread_queue_size",
                    "1024",
                    "-rtbufsize",
                    "100M",
                    "-probesize",
                    "1000000",
                    "-analyzeduration",
                    "1000000",
                    "-audio_buffer_size",
                    "50",
                    "-f",
                    "dshow",
                    "-i",
                    &format!("audio={mic_name}"),
                ]);
                has_real_mic = true;
                mic_filter = Some(build_audio_filter(args.noise_removal, args.volume_percent));
            }
        }
        if !has_real_mic {
            cmd.args(["-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo"]);
        }

        cmd.args([
            "-map",
            "0:v:0",
            "-map",
            "1:a:0",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "20",
            "-pix_fmt",
            "yuv420p",
            "-r",
            &fps_str,
        ]);
        if let Some(af) = mic_filter {
            cmd.args(["-af", &af]);
        }
        cmd.args(["-c:a", "aac", "-ar", "48000", "-ac", "2", "-b:a", "192k"]);
    }

    #[cfg(target_os = "macos")]
    {
        let use_mic = allow_real_mic && args.include_mic;
        let input = if use_mic { "1:0" } else { "1:none" };
        cmd.args(["-f", "avfoundation", "-framerate", &fps_str, "-i", input]);
        if !use_mic {
            cmd.args(["-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo"]);
            cmd.args(["-map", "0:v:0", "-map", "1:a:0"]);
        }
        cmd.args([
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-r", &fps_str,
        ]);
        if use_mic {
            let af = build_audio_filter(args.noise_removal, args.volume_percent);
            cmd.args(["-af", &af]);
        }
        cmd.args(["-c:a", "aac", "-ar", "48000", "-ac", "2", "-b:a", "192k"]);
    }

    #[cfg(target_os = "linux")]
    {
        let use_mic = allow_real_mic && args.include_mic;
        let display = std::env::var("DISPLAY").unwrap_or_else(|_| ":0.0".to_string());
        cmd.args([
            "-f",
            "x11grab",
            "-framerate",
            &fps_str,
            "-video_size",
            &format!("{}x{}", geom.w, geom.h),
            "-i",
            &format!("{display}+{},{}", geom.x, geom.y),
        ]);
        if use_mic {
            cmd.args(["-f", "pulse", "-i", "default"]);
        } else {
            cmd.args(["-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo"]);
        }
        cmd.args([
            "-map", "0:v:0", "-map", "1:a:0",
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-r", &fps_str,
        ]);
        if use_mic {
            let af = build_audio_filter(args.noise_removal, args.volume_percent);
            cmd.args(["-af", &af]);
        }
        cmd.args(["-c:a", "aac", "-ar", "48000", "-ac", "2", "-b:a", "192k"]);
    }

    cmd.arg(&temp_path)
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::from(log_file));

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed to start ffmpeg: {e}"))?;

    // Lightweight startup health check so instant ffmpeg errors surface right away.
    std::thread::sleep(Duration::from_millis(120));
    if let Ok(Some(status)) = child.try_wait() {
        let detail = read_short_log(Some(&log_path));
        cleanup_file(&temp_path);
        cleanup_file(&log_path);
        return Err(if detail.is_empty() {
            format!("ffmpeg exited immediately ({status})")
        } else {
            detail
        });
    }

    Ok((child, temp_path, log_path))
}

/// Spawns a segment, falling back to auto-detected mic if an explicit device name is stale,
/// and finally retrying with silent audio if a busy/unplugged microphone fails on startup.
fn spawn_segment(
    session_id: &str,
    part_idx: usize,
    args: &StartNativeRecorderArgs,
    geom: &WindowGeometry,
) -> Result<(Child, PathBuf, PathBuf), String> {
    match spawn_segment_inner(session_id, part_idx, args, geom, true) {
        Ok(res) => Ok(res),
        Err(err) if args.include_mic => {
            let had_explicit = args
                .audio_device
                .as_deref()
                .map(str::trim)
                .map(|s| !s.is_empty())
                .unwrap_or(false);
            if had_explicit {
                let mut fallback_args = args.clone();
                fallback_args.audio_device = None;
                if let Ok(res) =
                    spawn_segment_inner(session_id, part_idx, &fallback_args, geom, true)
                {
                    return Ok(res);
                }
            }
            // Retry without live mic so screen recording never fails because a headset is busy.
            spawn_segment_inner(session_id, part_idx, args, geom, false).map_err(|_| err)
        }
        Err(err) => Err(err),
    }
}

#[tauri::command]
pub fn recorder_start(
    window: Window,
    state: State<'_, RecorderState>,
    args: StartNativeRecorderArgs,
) -> Result<(), String> {
    let mut guard = state
        .active
        .lock()
        .map_err(|_| "Recorder state lock failed".to_string())?;
    if guard.is_some() {
        return Err("Recording is already running.".to_string());
    }
    if !recorder_is_available() {
        return Err("FFMPEG_NOT_FOUND".to_string());
    }

    let pos = window.outer_position().map_err(|e| e.to_string())?;
    let size = window.outer_size().map_err(|e| e.to_string())?;
    let mut x = pos.x.max(0);
    let mut y = pos.y.max(0);
    let mut w = size.width;
    let mut h = size.height;

    // Clamp strictly inside the active monitor bounds so maximized windows
    // (which carry invisible -8px shadow borders on Windows) never fail `gdigrab`.
    if let Ok(Some(monitor)) = window.current_monitor() {
        let mpos = monitor.position();
        let msize = monitor.size();
        let max_right = mpos.x + msize.width as i32;
        let max_bottom = mpos.y + msize.height as i32;
        if x < mpos.x {
            x = mpos.x;
        }
        if y < mpos.y {
            y = mpos.y;
        }
        if x + (w as i32) > max_right {
            w = (max_right - x).max(64) as u32;
        }
        if y + (h as i32) > max_bottom {
            h = (max_bottom - y).max(64) as u32;
        }
    }

    let geom = WindowGeometry {
        x: x.max(0),
        y: y.max(0),
        w: make_even(w),
        h: make_even(h),
    };

    let session_id = timestamp_slug();
    let (child, temp_path, log_path) = spawn_segment(&session_id, 0, &args, &geom)?;
    *guard = Some(ActiveSession {
        session_id,
        current_child: Some(child),
        current_part: Some(temp_path),
        current_log: Some(log_path),
        parts: Vec::new(),
        paused: false,
        args,
        geom,
    });
    Ok(())
}

#[tauri::command]
pub async fn recorder_pause(state: State<'_, RecorderState>) -> Result<(), String> {
    let (child_opt, part_opt, log_opt) = {
        let mut guard = state
            .active
            .lock()
            .map_err(|_| "Recorder state lock failed".to_string())?;
        let Some(session) = guard.as_mut() else {
            return Ok(());
        };
        if session.paused {
            return Ok(());
        }
        session.paused = true;
        (
            session.current_child.take(),
            session.current_part.take(),
            session.current_log.take(),
        )
    };

    if let Some(child) = child_opt {
        finalize_child(child, 8);
    }
    if let Some(l) = log_opt {
        cleanup_file(&l);
    }

    if let Some(part) = part_opt {
        if fs::metadata(&part).map(|m| m.len() > 0).unwrap_or(false) {
            if let Ok(mut guard) = state.active.lock() {
                if let Some(session) = guard.as_mut() {
                    session.parts.push(part);
                } else {
                    cleanup_file(&part);
                }
            }
        } else {
            cleanup_file(&part);
        }
    }
    Ok(())
}

#[tauri::command]
pub fn recorder_resume(state: State<'_, RecorderState>) -> Result<(), String> {
    let mut guard = state
        .active
        .lock()
        .map_err(|_| "Recorder state lock failed".to_string())?;
    let Some(session) = guard.as_mut() else {
        return Err("No paused recording session.".to_string());
    };
    if !session.paused {
        return Ok(());
    }
    let next_idx = session.parts.len();
    let (child, temp_path, log_path) =
        spawn_segment(&session.session_id, next_idx, &session.args, &session.geom)?;
    session.current_child = Some(child);
    session.current_part = Some(temp_path);
    session.current_log = Some(log_path);
    session.paused = false;
    Ok(())
}

/// Toggles microphone on/off seamlessly mid-recording by finalizing the current `.mkv`
/// segment and immediately starting the next segment with identical stream layout.
#[tauri::command]
pub async fn recorder_set_mic_enabled(
    state: State<'_, RecorderState>,
    enabled: bool,
) -> Result<(), String> {
    let (was_active, child_opt, part_opt, log_opt) = {
        let mut guard = state
            .active
            .lock()
            .map_err(|_| "Recorder state lock failed".to_string())?;
        let Some(session) = guard.as_mut() else {
            return Ok(());
        };
        if session.args.include_mic == enabled {
            return Ok(());
        }
        session.args.include_mic = enabled;
        if session.paused {
            return Ok(());
        }
        (
            true,
            session.current_child.take(),
            session.current_part.take(),
            session.current_log.take(),
        )
    };

    if !was_active {
        return Ok(());
    }

    if let Some(child) = child_opt {
        finalize_child(child, 6);
    }
    if let Some(l) = log_opt {
        cleanup_file(&l);
    }
    if let Some(part) = part_opt {
        if fs::metadata(&part).map(|m| m.len() > 0).unwrap_or(false) {
            if let Ok(mut guard) = state.active.lock() {
                if let Some(session) = guard.as_mut() {
                    session.parts.push(part);
                } else {
                    cleanup_file(&part);
                }
            }
        } else {
            cleanup_file(&part);
        }
    }

    let mut guard = state
        .active
        .lock()
        .map_err(|_| "Recorder state lock failed".to_string())?;
    let Some(session) = guard.as_mut() else {
        return Ok(());
    };
    let next_idx = session.parts.len();
    let (child, temp_path, log_path) =
        spawn_segment(&session.session_id, next_idx, &session.args, &session.geom)?;
    session.current_child = Some(child);
    session.current_part = Some(temp_path);
    session.current_log = Some(log_path);
    Ok(())
}

/// Converts 1 or more `.mkv` segments into a single `+faststart` `.mp4`.
/// Tries instant lossless `-c copy` first; if stream parameters differ across segments,
/// automatically falls back to a clean H.264/AAC re-encode so merging never fails.
fn finalize_segments_to_mp4(parts: &[PathBuf], output: &Path) -> Result<(), String> {
    let valid_parts: Vec<&PathBuf> = parts
        .iter()
        .filter(|p| fs::metadata(p).map(|m| m.len() > 0).unwrap_or(false))
        .collect();
    if valid_parts.is_empty() {
        return Err("Recording was empty".to_string());
    }

    if valid_parts.len() == 1 {
        let single = valid_parts[0];
        let copy_ok = hidden_ffmpeg()
            .args(["-y", "-hide_banner", "-loglevel", "error", "-i"])
            .arg(single)
            .args(["-c", "copy", "-movflags", "+faststart"])
            .arg(output)
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .map(|s| s.success())
            .unwrap_or(false)
            && fs::metadata(output).map(|m| m.len() > 0).unwrap_or(false);
        if copy_ok {
            return Ok(());
        }

        // Fallback re-encode if container copy failed
        let out = hidden_ffmpeg()
            .args(["-y", "-hide_banner", "-loglevel", "error", "-i"])
            .arg(single)
            .args([
                "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p",
                "-c:a", "aac", "-ar", "48000", "-ac", "2", "-b:a", "192k",
                "-movflags", "+faststart",
            ])
            .arg(output)
            .output()
            .map_err(|e| format!("Failed to finalize video: {e}"))?;
        if out.status.success() && fs::metadata(output).map(|m| m.len() > 0).unwrap_or(false) {
            return Ok(());
        }
        let err_txt = String::from_utf8_lossy(&out.stderr).trim().to_string();
        return Err(if err_txt.is_empty() {
            "Failed to finalize MP4".to_string()
        } else {
            err_txt.chars().take(80).collect()
        });
    }

    // Multiple segments: build concat list
    let list_path = std::env::temp_dir().join(format!("mindforge-concat-{}.txt", timestamp_slug()));
    let mut content = String::new();
    for p in &valid_parts {
        let escaped = p.to_string_lossy().replace('\\', "/").replace('\'', "'\\''");
        content.push_str(&format!("file '{escaped}'\n"));
    }
    fs::write(&list_path, content).map_err(|e| format!("Failed to write concat list: {e}"))?;

    // Pass 1: fast lossless stream-copy
    let fast_ok = hidden_ffmpeg()
        .args(["-y", "-hide_banner", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i"])
        .arg(&list_path)
        .args(["-c", "copy", "-movflags", "+faststart"])
        .arg(output)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
        && fs::metadata(output).map(|m| m.len() > 0).unwrap_or(false);

    if fast_ok {
        cleanup_file(&list_path);
        return Ok(());
    }

    // Pass 2: guaranteed re-encode fallback (handles any timestamp/codec boundary difference)
    let fallback = hidden_ffmpeg()
        .args(["-y", "-hide_banner", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i"])
        .arg(&list_path)
        .args([
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-ar", "48000", "-ac", "2", "-b:a", "192k",
            "-movflags", "+faststart",
        ])
        .arg(output)
        .output()
        .map_err(|e| format!("Failed to merge recording: {e}"))?;

    cleanup_file(&list_path);
    if fallback.status.success() && fs::metadata(output).map(|m| m.len() > 0).unwrap_or(false) {
        return Ok(());
    }
    let err_txt = String::from_utf8_lossy(&fallback.stderr).trim().to_string();
    Err(if err_txt.is_empty() {
        "Failed to merge recorded segments".to_string()
    } else {
        err_txt.chars().take(80).collect()
    })
}

fn copy_with_progress(
    app: &AppHandle,
    src: &Path,
    dst: &Path,
    start_pct: u8,
    end_pct: u8,
) -> Result<(), String> {
    let total = fs::metadata(src).map(|m| m.len()).unwrap_or(0).max(1);
    let mut reader = File::open(src).map_err(|e| format!("Failed to open temp recording: {e}"))?;
    let mut writer = File::create(dst).map_err(|e| format!("Failed to create output file: {e}"))?;

    let mut buf = vec![0u8; 256 * 1024];
    let mut copied: u64 = 0;
    let mut last_reported: u8 = start_pct;

    loop {
        let n = reader.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        writer.write_all(&buf[..n]).map_err(|e| e.to_string())?;
        copied += n as u64;
        let frac = (copied as f64 / total as f64).min(1.0);
        let pct = start_pct + ((end_pct - start_pct) as f64 * frac) as u8;
        if pct >= last_reported.saturating_add(2) || pct == end_pct {
            last_reported = pct;
            emit_progress(app, "saving", pct, &format!("{pct}%"), None);
        }
    }

    writer.flush().map_err(|e| e.to_string())?;
    Ok(())
}

fn default_recordings_dir() -> PathBuf {
    #[cfg(target_os = "windows")]
    if let Ok(profile) = std::env::var("USERPROFILE") {
        return PathBuf::from(profile).join("Videos").join("MindForge");
    }
    #[cfg(target_os = "macos")]
    if let Ok(home) = std::env::var("HOME") {
        return PathBuf::from(home).join("Movies").join("MindForge");
    }
    #[cfg(target_os = "linux")]
    if let Ok(home) = std::env::var("HOME") {
        return PathBuf::from(home).join("Videos").join("MindForge");
    }
    std::env::temp_dir().join("MindForge")
}

/// Returns the default MindForge screen recordings folder.
#[tauri::command]
pub fn recorder_get_default_save_dir() -> String {
    default_recordings_dir().to_string_lossy().to_string()
}

/// Opens the saved recording in the OS file manager (selecting the file when possible).
#[tauri::command]
pub fn recorder_open_folder(path: String) -> Result<(), String> {
    let target = PathBuf::from(path.trim());
    #[cfg(target_os = "windows")]
    {
        if target.is_file() {
            Command::new("explorer")
                .args(["/select,", &target.to_string_lossy()])
                .spawn()
                .map_err(|e| format!("Failed to open Explorer: {e}"))?;
        } else {
            let dir = if target.is_dir() {
                target
            } else {
                default_recordings_dir()
            };
            let _ = fs::create_dir_all(&dir);
            Command::new("explorer")
                .arg(dir)
                .spawn()
                .map_err(|e| format!("Failed to open Explorer: {e}"))?;
        }
        return Ok(());
    }
    #[cfg(target_os = "macos")]
    {
        if target.is_file() {
            Command::new("open")
                .args(["-R", &target.to_string_lossy()])
                .spawn()
                .map_err(|e| format!("Failed to open Finder: {e}"))?;
        } else {
            let dir = if target.is_dir() {
                target
            } else {
                default_recordings_dir()
            };
            let _ = fs::create_dir_all(&dir);
            Command::new("open")
                .arg(dir)
                .spawn()
                .map_err(|e| format!("Failed to open Finder: {e}"))?;
        }
        return Ok(());
    }
    #[cfg(target_os = "linux")]
    {
        let dir = if target.is_file() {
            target
                .parent()
                .map(Path::to_path_buf)
                .unwrap_or_else(default_recordings_dir)
        } else if target.is_dir() {
            target
        } else {
            default_recordings_dir()
        };
        let _ = fs::create_dir_all(&dir);
        Command::new("xdg-open")
            .arg(dir)
            .spawn()
            .map_err(|e| format!("Failed to open file manager: {e}"))?;
        return Ok(());
    }
}

#[tauri::command]
pub async fn recorder_stop_and_save(
    app: AppHandle,
    state: State<'_, RecorderState>,
    save_dir: Option<String>,
) -> Result<Option<String>, String> {
    let Some(mut session) = ({
        let mut guard = state
            .active
            .lock()
            .map_err(|_| "Recorder state lock failed".to_string())?;
        guard.take()
    }) else {
        return Ok(None);
    };

    emit_progress(&app, "finalizing", 15, "Finalizing…", None);

    if let Some(child) = session.current_child.take() {
        finalize_child(child, 10);
    }

    let last_err = read_short_log(session.current_log.as_deref());
    if let Some(l) = session.current_log.take() {
        cleanup_file(&l);
    }

    if let Some(part) = session.current_part.take() {
        if fs::metadata(&part).map(|m| m.len() > 0).unwrap_or(false) {
            session.parts.push(part);
        } else {
            cleanup_file(&part);
        }
    }

    if session.parts.is_empty() {
        let msg = if last_err.is_empty() {
            "Recording was empty".to_string()
        } else {
            last_err
        };
        emit_progress(&app, "error", 0, &msg, None);
        return Err(msg);
    }

    emit_progress(
        &app,
        "finalizing",
        30,
        if session.parts.len() > 1 { "Merging…" } else { "Encoding MP4…" },
        None,
    );

    let merged_temp = std::env::temp_dir().join(format!("mindforge-final-{}.mp4", session.session_id));
    if let Err(err) = finalize_segments_to_mp4(&session.parts, &merged_temp) {
        cleanup_parts(&session.parts, Some(&merged_temp), None);
        emit_progress(&app, "error", 0, &err, None);
        return Err(err);
    }
    cleanup_parts(&session.parts, None, None);

    let target_dir = save_dir
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(default_recordings_dir);
    if let Err(err) = fs::create_dir_all(&target_dir) {
        let msg = format!("Cannot create folder: {err}");
        cleanup_file(&merged_temp);
        emit_progress(&app, "error", 0, &msg, None);
        return Err(msg);
    }

    let filename = format!("MindForge_{}.mp4", readable_filename_timestamp());
    let dest = target_dir.join(filename);

    emit_progress(&app, "saving", 55, "55%", None);

    if let Err(err) = copy_with_progress(&app, &merged_temp, &dest, 55, 100) {
        cleanup_file(&merged_temp);
        emit_progress(&app, "error", 0, &err, None);
        return Err(err);
    }

    cleanup_file(&merged_temp);
    let dest_str = dest.to_string_lossy().to_string();
    emit_progress(&app, "saved", 100, "", Some(dest_str.clone()));
    Ok(Some(dest_str))
}
