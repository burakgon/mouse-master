//! Haptic feedback motor (feature 0x19B0), e.g. on the MX Master 4.

use serde::Serialize;

use crate::device::Device;
use crate::error::Result;
use crate::features::id;

/// Waveforms a device may support, as advertised in its capability bitmap, and what they are called
/// here. Logitech calls the first ones sharp and damp state change, sharp, damp and subtle collision,
/// and whisper collision.
pub const WAVEFORMS: &[(u8, &str)] = &[
    (0x00, "sharp"),
    (0x01, "damp"),
    (0x02, "bump"),
    (0x03, "cushion"),
    (0x04, "subtle"),
    (0x1B, "whisper"),
    (0x05, "happy"),
    (0x06, "angry"),
    (0x07, "done"),
    (0x08, "square"),
    (0x09, "wave"),
    (0x0A, "firework"),
    (0x0B, "mad"),
    (0x0C, "knock"),
    (0x0D, "jingle"),
    (0x0E, "ringing"),
];

pub fn waveform(name: &str) -> Option<u8> {
    WAVEFORMS.iter().find(|w| w.1 == name).map(|w| w.0)
}

#[derive(Debug, Clone, Serialize)]
pub struct HapticConfig {
    pub enabled: bool,
    /// Intensity in percent.
    pub level: u8,
    /// The device only supports four discrete levels (25/50/75/100).
    pub discrete_levels: bool,
    /// Names of the supported waveforms.
    pub waveforms: Vec<&'static str>,
}

pub async fn read(dev: &Device) -> Result<HapticConfig> {
    let caps = dev.call(id::HAPTIC, 0, &[]).await?;
    let bitmap = caps.u32(4);
    let waveforms = WAVEFORMS.iter().filter(|(id, _)| bitmap & (1 << id) != 0).map(|w| w.1).collect();
    let cfg = dev.call(id::HAPTIC, 1, &[]).await?;
    Ok(HapticConfig {
        enabled: cfg.u8(0) & 0x01 != 0,
        level: cfg.u8(1).min(100),
        discrete_levels: cfg.u8(2) & 0x01 != 0,
        waveforms,
    })
}

pub async fn set(dev: &Device, enabled: bool, level: u8) -> Result<()> {
    let level = if enabled { level.clamp(1, 100) } else { level.min(100) };
    dev.call(id::HAPTIC, 2, &[enabled as u8, level]).await.map(|_| ())
}

pub async fn play(dev: &Device, waveform: u8) -> Result<()> {
    dev.call(id::HAPTIC, 4, &[waveform]).await.map(|_| ())
}
