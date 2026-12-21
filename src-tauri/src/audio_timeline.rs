//! Platform-independent audio timeline used by the Windows capture mixer.
//!
//! The mixer is paced by one wall clock. Each source (system, microphone) feeds
//! a `Track`; a source that delivers nothing (WASAPI loopback sends no packets
//! while the PC is silent, a headset gets unplugged) is padded with silence, so
//! the recording never drifts from the video.

use std::collections::VecDeque;

pub const SAMPLE_RATE: usize = 48_000;
/// Jitter cushion inserted whenever a source (re)starts.
const CUSHION_FRAMES: usize = SAMPLE_RATE * 40 / 1000;
/// Above this backlog the source clock runs fast: drop back to the cushion.
const MAX_FRAMES: usize = SAMPLE_RATE * 250 / 1000;

/// Interleaved stereo f32 queue for one source.
pub struct Track {
    samples: VecDeque<f32>,
    starved: bool,
}

impl Default for Track {
    fn default() -> Self {
        Self { samples: VecDeque::new(), starved: true }
    }
}

impl Track {
    pub fn push(&mut self, stereo: &[f32]) {
        if self.starved {
            self.samples.clear();
            self.samples.resize(CUSHION_FRAMES * 2, 0.0);
            self.starved = false;
        }
        self.samples.extend(stereo.iter().copied());
        if self.samples.len() > MAX_FRAMES * 2 {
            let excess = self.samples.len() - CUSHION_FRAMES * 2;
            self.samples.drain(..excess - excess % 2);
        }
    }

    pub fn reset(&mut self) {
        self.samples.clear();
        self.starved = true;
    }

    fn next_frame(&mut self) -> (f32, f32) {
        if self.samples.len() < 2 {
            self.starved = true;
            return (0.0, 0.0);
        }
        let left = self.samples.pop_front().unwrap_or(0.0);
        let right = self.samples.pop_front().unwrap_or(0.0);
        (left, right)
    }
}

/// Appends `frames` 4-channel f32le frames: system L/R then microphone L/R.
/// Both sources share one stream, so they stay sample-aligned in FFmpeg.
pub fn interleave(system: &mut Track, microphone: &mut Track, frames: usize, out: &mut Vec<u8>) {
    out.reserve(frames * 16);
    for _ in 0..frames {
        let (sl, sr) = system.next_frame();
        let (ml, mr) = microphone.next_frame();
        for value in [sl, sr, ml, mr] {
            out.extend_from_slice(&value.to_le_bytes());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn channels(bytes: &[u8]) -> Vec<f32> {
        bytes.chunks_exact(4).map(|c| f32::from_le_bytes([c[0], c[1], c[2], c[3]])).collect()
    }

    #[test]
    fn silent_sources_still_produce_every_frame() {
        let mut out = Vec::new();
        interleave(&mut Track::default(), &mut Track::default(), 480, &mut out);
        assert_eq!(out.len(), 480 * 16);
        assert!(channels(&out).iter().all(|v| *v == 0.0));
    }

    #[test]
    fn each_source_keeps_its_own_channels_after_the_cushion() {
        let (mut sys, mut mic) = (Track::default(), Track::default());
        sys.push(&[0.5, 0.5]);
        mic.push(&[0.25, 0.25]);
        let mut out = Vec::new();
        interleave(&mut sys, &mut mic, CUSHION_FRAMES + 1, &mut out);
        let values = channels(&out);
        assert_eq!(&values[values.len() - 4..], &[0.5, 0.5, 0.25, 0.25]);
    }

    #[test]
    fn backlog_is_bounded() {
        let mut track = Track::default();
        track.push(&vec![0.1; SAMPLE_RATE * 2]);
        assert!(track.samples.len() <= MAX_FRAMES * 2);
    }
}
