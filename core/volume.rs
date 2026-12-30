//! Cubic Yee mesh. E lives on edges, Z0*H on faces. Indices identify
//! the low corner of a voxel. Each field's fourth lane holds averaged power.
pub const S: f32 = 0.5;
pub const BATCH: usize = 12;
pub const SIDE_MM: f64 = 768.0;
type Field = [f32; 4];

#[derive(Clone, Copy)]
#[repr(C)]
pub struct Material {
    // Bits 0..2 pin Ex/Ey/Ez, bits 3..5 drive gap edges.
    pub mask: u32,
    pub decay: f32,
}

pub struct Volume {
    pub n: usize,
    pub cells: Vec<Material>,
    pub e: Vec<Field>,
    pub h: Vec<Field>,
    pub time_ns: f64,
    pub dt_ns: f64,
    phase: f64,
    // One uniform per step at WebGPU dynamic offset alignment.
    pub drive: Vec<[f32; 64]>,
    pub image: Vec<[u8; 4]>,
}

impl Volume {
    pub fn new(n: usize, cpu: bool) -> Self {
        assert!(matches!(n, 64 | 96 | 128));
        let len = n * n * n;
        let mut cells = Vec::with_capacity(len);
        let depth = n / 8;
        let loss: Vec<f32> = (0..=depth)
            .map(|d| {
                let t = 1.0 - d as f32 / depth as f32;
                (-5.0 * t * t * t / depth as f32).exp()
            })
            .collect();
        for z in 0..n {
            for y in 0..n {
                for x in 0..n {
                    let d = x.min(y).min(z).min(n - 1 - x.max(y).max(z));
                    cells.push(Material {
                        mask: 0,
                        decay: loss[d.min(depth)],
                    });
                }
            }
        }
        let alloc = || if cpu { vec![[0.; 4]; len] } else { Vec::new() };
        Self {
            n,
            cells,
            e: alloc(),
            h: alloc(),
            time_ns: 0.,
            dt_ns: S as f64 * SIDE_MM / (299.792458 * n as f64),
            phase: 0.,
            drive: vec![[0.; 64]; BATCH],
            image: vec![[0; 4]; n * n],
        }
    }

    pub fn reset(&mut self, geometry: bool) {
        self.phase = 0.;
        self.time_ns = 0.;
        self.e.fill([0.; 4]);
        self.h.fill([0.; 4]);
        if geometry {
            for m in &mut self.cells {
                m.mask = 0;
            }
        }
    }

    // A finite square PEC rod. Keep the width odd so the centerline is
    // always a cell center. A gap removes one transverse voxel layer.
    pub fn rod(
        &mut self,
        mut a: [usize; 3],
        mut b: [usize; 3],
        radius: usize,
        gap: Option<usize>,
    ) -> bool {
        let n = self.n;
        if radius > 2 || (0..3).filter(|&k| a[k] != b[k]).count() != 1 {
            return false;
        }
        let axis = (0..3).find(|&k| a[k] != b[k]).unwrap();
        if a[axis] > b[axis] {
            std::mem::swap(&mut a, &mut b);
        }
        for k in 0..3 {
            if a[k] < 2 + radius || b[k] >= n - 2 - radius {
                return false;
            }
            if k != axis {
                a[k] -= radius;
                b[k] += radius;
            }
        }
        if let Some(g) = gap {
            if g <= a[axis] || g >= b[axis] {
                return false;
            }
        }
        let strides = [1, n, n * n];
        for z in a[2]..=b[2] {
            for y in a[1]..=b[1] {
                for x in a[0]..=b[0] {
                    let idx = x + n * (y + n * z);
                    let driven = Some([x, y, z][axis]) == gap;
                    // Pin all 12 bounding edges of every metal voxel. On the
                    // driven layer, excite only the four edges along the rod.
                    for k in 0..3 {
                        if driven && k != axis {
                            continue;
                        }
                        let bit = 1 << (k + if driven { 3 } else { 0 });
                        let u = strides[(k + 1) % 3];
                        let v = strides[(k + 2) % 3];
                        for i in [idx, idx + u, idx + v, idx + u + v] {
                            self.cells[i].mask |= bit;
                        }
                    }
                }
            }
        }
        true
    }

    pub fn shorted(&self) -> bool {
        self.cells.iter().any(|m| (m.mask & (m.mask >> 3) & 7) != 0)
    }

    pub fn advance(&mut self, count: usize, ghz: f64) {
        assert!(count <= BATCH && (0.4..=1.8).contains(&ghz));
        let delta = ghz * self.dt_ns;
        let alpha = (1. - (-delta / 1.35).exp()) as f32;
        for k in 0..count {
            self.phase = (self.phase + delta).fract();
            let ramp = (self.time_ns * ghz).min(1.);
            let value =
                (ramp * (std::f64::consts::TAU * self.phase).sin() * self.n as f64 / 96.) as f32;
            self.time_ns += self.dt_ns;
            self.drive[k][..4].copy_from_slice(&[self.n as f32, value, alpha, S]);
            if !self.e.is_empty() {
                self.step(value, alpha);
            }
        }
    }

    fn step(&mut self, source: f32, alpha: f32) {
        let (n, e, h, m) = (self.n, &mut self.e, &mut self.h, &self.cells);
        let plane = n * n;
        // The untouched exterior shell is held at zero, behind the sponge.
        for z in 1..n - 1 {
            for y in 1..n - 1 {
                let j = z * plane + y * n;
                for i in j + 1..j + n - 1 {
                    let [x, y, z, _] = e[i];
                    let [hx, hy, hz, p] = h[i];
                    let a = m[i].decay;
                    let u = a * (hx - S * ((e[i + n][2] - z) - (e[i + plane][1] - y)));
                    let v = a * (hy - S * ((e[i + plane][0] - x) - (e[i + 1][2] - z)));
                    let w = a * (hz - S * ((e[i + 1][1] - y) - (e[i + n][0] - x)));
                    h[i] = [u, v, w, p + alpha * (u * u + v * v + w * w - p)];
                }
            }
        }
        for z in 1..n - 1 {
            for y in 1..n - 1 {
                let j = z * plane + y * n;
                for i in j + 1..j + n - 1 {
                    let [x, y, z, _] = h[i];
                    let [ex, ey, ez, p] = e[i];
                    let Material { mask, decay: a } = m[i];
                    let mut u = a * (ex + S * ((z - h[i - n][2]) - (y - h[i - plane][1])));
                    let mut v = a * (ey + S * ((x - h[i - plane][0]) - (z - h[i - 1][2])));
                    let mut w = a * (ez + S * ((y - h[i - 1][1]) - (x - h[i - n][0])));
                    if mask != 0 {
                        if mask & 1 != 0 {
                            u = 0.
                        } else if mask & 8 != 0 {
                            u = source
                        }
                        if mask & 2 != 0 {
                            v = 0.
                        } else if mask & 16 != 0 {
                            v = source
                        }
                        if mask & 4 != 0 {
                            w = 0.
                        } else if mask & 32 != 0 {
                            w = source
                        }
                    }
                    e[i] = [u, v, w, p + alpha * (u * u + v * v + w * w - p)];
                }
            }
        }
    }

    // The renderer returns just one slice. Rows run from high to low V.
    pub fn slice(&mut self, normal: usize, layer: usize, mode: usize, gain: f32) {
        let n = self.n;
        let [u, v, w] = [[n, n * n, 1], [1, n * n, n], [1, n, n * n]][normal];
        for row in 0..n {
            for col in 0..n {
                let i = col * u + (n - 1 - row) * v + layer * w;
                let f = if mode == 1 || mode >= 5 {
                    self.h[i]
                } else {
                    self.e[i]
                };
                let val = if mode < 2 {
                    f[3].max(0.).sqrt()
                } else {
                    f[(mode - 2) % 3]
                };
                let a = (val.abs() * gain).sqrt().min(1.);
                let tint = if mode < 2 {
                    [0.05 + 0.9 * a.powi(3), 0.9, 1. - 0.65 * a * a]
                } else if val < 0. {
                    [1., 0.26, 0.38]
                } else {
                    [0.14, 0.83, 1.]
                };
                let rgb = tint.map(|x| (255. * x * a) as u8);
                self.image[row * n + col] = [rgb[0], rgb[1], rgb[2], 255];
            }
        }
    }
}
