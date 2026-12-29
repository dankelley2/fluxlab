use crate::COURANT;
use std::f64::consts::TAU;
pub const MAX_SOURCES: usize = 16;
pub const BATCH: usize = 32;
pub const PERIOD: usize = 512;
pub const PROBES: usize = 8;
pub const ANGLES: usize = 360;
#[derive(Default, Clone, Copy)]
pub struct Source {
    pub index: usize,
    pub axis: u32,
    pub phase: f64,
    pub amp: f64,
}
pub struct Clock {
    pub freq: f64,
    pub phase: f64,
    pub steps: u64,
    pub dt_ns: f64,
    pub sources: Vec<Source>,
    pub probes: Vec<usize>,
    pub batch: Vec<[f32; 64]>,
}
impl Clock {
    pub fn new(n: usize) -> Self {
        Self {
            freq: 1.2,
            phase: 0.,
            steps: 0,
            dt_ns: COURANT as f64 * 2.56 / (0.299792458 * n as f64),
            sources: Vec::with_capacity(MAX_SOURCES),
            probes: Vec::with_capacity(PROBES),
            batch: vec![[0.; 64]; BATCH],
        }
    }
    pub fn advance(
        &mut self,
        n: usize,
        count: usize,
        component: usize,
        mode: usize,
        gain: f32,
        log: f32,
    ) {
        let delta = self.freq * self.dt_ns * TAU;
        for p in &mut self.batch[..count] {
            self.phase = (self.phase + delta) % TAU;
            p[0] = n as f32;
            p[1] = component as f32;
            p[2] = mode as f32;
            p[3] = gain;
            p[4] = self.phase.sin() as f32;
            p[5] = self.phase.cos() as f32;
            p[6] = (1. - (-delta / (1.35 * TAU)).exp()) as f32;
            p[7] = (self.steps % PERIOD as u64) as f32;
            p[8] = self.probes.len() as f32;
            p[9] = log;
            for (k, &i) in self.probes.iter().enumerate() {
                p[12 + k] = i as f32;
            }
            let ramp = (self.steps as f64 * delta / TAU).min(1.);
            for (k, s) in self.sources.iter().enumerate() {
                p[20 + k] = ((self.phase + s.phase).sin() * s.amp * ramp * n as f64 / 256.) as f32;
            }
            self.steps += 1;
        }
    }
}
