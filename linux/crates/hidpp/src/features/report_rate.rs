//! Polling rate: report rate (0x8060) and extended report rate (0x8061), in times a second.

use serde::Serialize;

use crate::device::Device;
use crate::error::{Error, Result};
use crate::features::id;

#[derive(Debug, Clone, Serialize)]
pub struct ReportRate {
    pub supported: Vec<u32>,
    pub current: u32,
}

/// Rates of the extended feature, indexed by their wire value.
const EXTENDED_RATES: [u32; 7] = [125, 250, 500, 1000, 2000, 4000, 8000];

pub fn report_rate_feature(dev: &Device) -> Option<u16> {
    [id::EXTENDED_REPORT_RATE, id::REPORT_RATE].into_iter().find(|f| dev.has(*f))
}

pub async fn read(dev: &Device) -> Result<ReportRate> {
    match report_rate_feature(dev) {
        Some(id::REPORT_RATE) => {
            let flags = dev.call(id::REPORT_RATE, 0, &[]).await?.u8(0);
            let supported = (0..8).filter(|i| flags & (1 << i) != 0).map(|i| 1000 / (i as u32 + 1)).collect();
            let ms = dev.call(id::REPORT_RATE, 1, &[]).await?.u8(0) as u32;
            Ok(ReportRate { supported, current: 1000 / ms.max(1) })
        }
        Some(id::EXTENDED_REPORT_RATE) => {
            let flags = dev.call(id::EXTENDED_REPORT_RATE, 1, &[]).await?.u16(0);
            let supported = (0..7).filter(|i| flags & (1 << i) != 0).map(|i| EXTENDED_RATES[i]).collect();
            let idx = dev.call(id::EXTENDED_REPORT_RATE, 2, &[]).await?.u8(0) as usize;
            Ok(ReportRate { supported, current: EXTENDED_RATES.get(idx).copied().unwrap_or(1000) })
        }
        _ => Err(Error::FeatureNotSupported(id::REPORT_RATE)),
    }
}

pub async fn set(dev: &Device, rate: u32) -> Result<()> {
    match report_rate_feature(dev) {
        Some(id::REPORT_RATE) => {
            let ms = (1000 / rate.max(1)).clamp(1, 8) as u8;
            dev.call(id::REPORT_RATE, 2, &[ms]).await.map(|_| ())
        }
        Some(id::EXTENDED_REPORT_RATE) => {
            let idx = EXTENDED_RATES
                .iter()
                .position(|&r| r == rate)
                .ok_or_else(|| Error::Protocol(format!("unsupported report rate {rate} Hz")))?;
            dev.call(id::EXTENDED_REPORT_RATE, 3, &[idx as u8]).await.map(|_| ())
        }
        _ => Err(Error::FeatureNotSupported(id::REPORT_RATE)),
    }
}
