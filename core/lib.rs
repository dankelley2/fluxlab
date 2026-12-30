pub mod material;
pub mod measurement;
pub mod oscillator;
pub mod render;
pub mod solver;
pub mod volume;
#[cfg(target_arch = "wasm32")]
mod volume_wasm;
use material::Grid;
use oscillator::*;
use solver::Solver;

// Normalized Courant number below 1/sqrt(2); dx = dy.
pub const COURANT: f32 = 0.65;
pub struct World {
    pub grid: Grid,
    pub clock: Clock,
    pub cpu: Solver,
    pub samples: Vec<f32>,
    pub pixels: Vec<u32>,
    pub palette: Vec<u32>,
    pub report: Vec<f32>,
    pub circle: Vec<f32>,
}
impl World {
    pub fn new(n: usize) -> Self {
        assert!(matches!(n, 256 | 512 | 1024 | 2048));
        Self {
            grid: Grid::new(n),
            clock: Clock::new(n),
            cpu: Solver::default(),
            samples: vec![0.; PROBES * PERIOD],
            pixels: Vec::new(),
            palette: render::palette(),
            report: vec![0.; 772],
            circle: vec![0.; ANGLES],
        }
    }
}
#[cfg(target_arch = "wasm32")]
mod wasm;
