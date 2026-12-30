//! Cubic Yee mesh. E lives on edges, Z0*H on faces. Indices identify
//! the low corner of a voxel. Each field's fourth lane holds averaged power.
pub const S: f32 = 0.5;
pub const BATCH: usize = 12;
pub const FEEDS: usize = 16;
pub const SIDE_MM: f64 = 768.0;
type Field = [f32; 4];
const IMAGE_SIDE: usize = 192;

#[derive(Clone, Copy)]
#[repr(C)]
pub struct Material {
    // Bits 0..2 pin Ex/Ey/Ez, bits 3..5 drive gap edges. Bits 6..17
    // store a four-bit feed index for each axis. No extra voxel storage.
    pub mask: u32,
    pub decay: f32,
}

pub struct Volume {
    pub n: usize,
    // Local Z range including one halo plane at each internal boundary.
    first: usize,
    layers: usize,
    // A single scalar channel is assembled only for the split CPU renderer.
    channel: Vec<f32>,
    pub cells: Vec<Material>,
    pub e: Vec<Field>,
    pub h: Vec<Field>,
    pub time_ns: f64,
    pub dt_ns: f64,
    phase: f64,
    sources: [[f64; 2]; FEEDS],
    // One uniform per step at WebGPU dynamic offset alignment.
    pub drive: Vec<[f32; 64]>,
    pub image: Vec<[u8; 4]>,
    pub camera: [f32; 16],
}

impl Volume {
    pub fn new(n: usize, cpu: bool) -> Self {
        Self::section(n, cpu, 0, n)
    }

    pub fn section(n: usize, cpu: bool, first: usize, end: usize) -> Self {
        assert!(matches!(n, 64 | 96 | 128 | 256 | 512));
        assert!(first + 2 < end && end <= n);
        let layers = end - first;
        let len = n * n * layers;
        let mut cells = Vec::with_capacity(len);
        let depth = n / 8;
        let loss: Vec<f32> = (0..=depth)
            .map(|d| {
                let t = 1.0 - d as f32 / depth as f32;
                (-5.0 * t * t * t / depth as f32).exp()
            })
            .collect();
        for z in first..end {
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
            first,
            layers,
            channel: if layers == n {
                Vec::new()
            } else {
                vec![0.; if first == 0 { n * n * n } else { len }]
            },
            cells,
            e: alloc(),
            h: alloc(),
            time_ns: 0.,
            dt_ns: S as f64 * SIDE_MM / (299.792458 * n as f64),
            phase: 0.,
            sources: [[0.; 2]; FEEDS],
            drive: vec![[0.; 64]; BATCH],
            image: if cpu {
                vec![[0; 4]; IMAGE_SIDE.max(n).pow(2)]
            } else {
                Vec::new()
            },
            camera: [0.; 16],
        }
    }

    pub fn reset(&mut self, geometry: bool) {
        self.phase = 0.;
        self.time_ns = 0.;
        self.e.fill([0.; 4]);
        self.h.fill([0.; 4]);
        if geometry {
            self.sources.fill([0.; 2]);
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
        feed: usize,
    ) -> bool {
        let n = self.n;
        if radius > 20 || (0..3).filter(|&k| a[k] != b[k]).count() != 1 {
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
            if g <= a[axis] || g >= b[axis] || feed >= FEEDS {
                return false;
            }
            self.sources[feed] = [1., 0.];
        }
        let strides = [1, n, n * n];
        // A voxel immediately below this section also owns edges on its
        // first plane. Clip the edges individually at the section boundary.
        let base = self.first * n * n;
        for z in a[2].max(self.first.saturating_sub(1))..=b[2].min(self.first + self.layers - 1) {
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
                        let bit = if driven {
                            (1 << (k + 3)) | ((feed as u32) << (6 + 4 * k))
                        } else {
                            1 << k
                        };
                        let u = strides[(k + 1) % 3];
                        let v = strides[(k + 2) % 3];
                        for i in [idx, idx + u, idx + v, idx + u + v] {
                            if let Some(cell) = self.cells.get_mut(i.wrapping_sub(base)) {
                                cell.mask |= bit;
                            }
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

    pub fn tune(&mut self, id: usize, amplitude: f64, degrees: f64) {
        assert!(id < FEEDS && (0.0..=2.0).contains(&amplitude) && degrees.is_finite());
        self.sources[id] = [amplitude, degrees.to_radians()];
    }

    pub fn advance(&mut self, count: usize, ghz: f64) {
        assert!(count <= BATCH && (0.4..=1.8).contains(&ghz));
        // Split domains synchronize H externally between each pair of updates.
        assert!(self.layers == self.n || count <= 1);
        let delta = ghz * self.dt_ns;
        let alpha = (1. - (-delta / 1.35).exp()) as f32;
        for k in 0..count {
            self.phase = (self.phase + delta).fract();
            let ramp = (self.time_ns * ghz).min(1.);
            // One phase accumulator for all ports. Both backends consume
            // these exact samples, including when a feed is turned down.
            let theta = std::f64::consts::TAU * self.phase;
            let samples: [f32; FEEDS] = self.sources.map(|[amplitude, offset]| {
                if amplitude == 0. {
                    0.
                } else {
                    (amplitude * ramp * (theta + offset).sin() * self.n as f64 / 96.) as f32
                }
            });
            self.time_ns += self.dt_ns;
            self.drive[k][..4].copy_from_slice(&[self.n as f32, 0., alpha, S]);
            self.drive[k][4..4 + FEEDS].copy_from_slice(&samples);
            if !self.e.is_empty() {
                if self.layers == self.n {
                    self.magnetic(alpha);
                }
                self.electric(&samples, alpha);
            }
        }
    }

    pub fn section_magnetic(&mut self, ghz: f64) {
        self.magnetic((1. - (-ghz * self.dt_ns / 1.35).exp()) as f32)
    }

    fn magnetic(&mut self, alpha: f32) {
        let (n, e, h, m) = (self.n, &mut self.e, &mut self.h, &self.cells);
        let plane = n * n;
        // The untouched exterior shell is held at zero, behind the sponge.
        for z in 1..self.layers - 1 {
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
    }

    fn electric(&mut self, drive: &[f32; FEEDS], alpha: f32) {
        let (n, e, h, m) = (self.n, &mut self.e, &self.h, &self.cells);
        let plane = n * n;
        for z in 1..self.layers - 1 {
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
                            u = drive[((mask >> 6) & 15) as usize]
                        }
                        if mask & 2 != 0 {
                            v = 0.
                        } else if mask & 16 != 0 {
                            v = drive[((mask >> 10) & 15) as usize]
                        }
                        if mask & 4 != 0 {
                            w = 0.
                        } else if mask & 32 != 0 {
                            w = drive[((mask >> 14) & 15) as usize]
                        }
                    }
                    e[i] = [u, v, w, p + alpha * (u * u + v * v + w * w - p)];
                }
            }
        }
    }

    // Export just the requested scalar, excluding duplicate halo planes.
    // The first section has room for the entire channel for ray casting.
    pub fn pack(&mut self, mode: usize) -> *mut f32 {
        let first = usize::from(self.first != 0) * self.n * self.n;
        let end = (self.layers - usize::from(self.first + self.layers != self.n)) * self.n * self.n;
        let field = if mode == 1 || mode >= 5 {
            &self.h
        } else {
            &self.e
        };
        let lane = if mode < 2 { 3 } else { (mode - 2) % 3 };
        for (out, f) in self.channel.iter_mut().zip(&field[first..end]) {
            *out = f[lane]
        }
        self.channel.as_mut_ptr()
    }

    // Single-slice mode. Rows run from high to low V.
    pub fn slice(&mut self, normal: usize, layer: usize, mode: usize, gain: f32) {
        let n = self.n;
        let [u, v, w] = [[n, n * n, 1], [1, n * n, n], [1, n, n * n]][normal];
        for row in 0..n {
            for col in 0..n {
                let i = col * u + (n - 1 - row) * v + layer * w;
                let q = if !self.channel.is_empty() {
                    self.channel[i]
                } else {
                    let f = if mode == 1 || mode >= 5 {
                        self.h[i]
                    } else {
                        self.e[i]
                    };
                    f[if mode < 2 { 3 } else { (mode - 2) % 3 }]
                };
                let val = if mode < 2 { q.max(0.).sqrt() } else { q };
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

    // Front-to-back orthographic compositing. The camera packs its vectors in
    // layer coordinates (U, V, depth) so each sample needs four neighbors.
    pub fn render(&mut self, axis: usize, mode: usize, gain: f32, opacity: f32, size: usize) {
        assert!(axis < 3 && mode < 8 && size <= IMAGE_SIDE);
        let n = self.n;
        let strides = [1, n, n * n];
        let (su, sv, sw) = (
            strides[(axis + 1) % 3],
            strides[(axis + 2) % 3],
            strides[axis],
        );
        let field = if mode == 1 || mode >= 5 {
            &self.h
        } else {
            &self.e
        };
        let lane = if mode < 2 { 3 } else { (mode - 2) % 3 };
        let f = |i: usize| {
            if self.channel.is_empty() {
                field[i][lane]
            } else {
                self.channel[i]
            }
        };
        let mix = |a: f32, b: f32, t: f32| a + (b - a) * t;
        let ray = self.camera;
        let edge = (n - 1) as f32;
        for row in 0..size {
            let y = (row as f32 + 0.5) / size as f32 - 0.5;
            for col in 0..size {
                let x = (col as f32 + 0.5) / size as f32 - 0.5;
                let u0 = ray[0] + ray[4] * x + ray[8] * y;
                let v0 = ray[1] + ray[5] * x + ray[9] * y;
                let mut rgb = [0.; 3];
                let mut alpha = 0.;
                for layer in 0..n {
                    let u = u0 + layer as f32 * ray[12];
                    let v = v0 + layer as f32 * ray[13];
                    if u < 0. || u > edge || v < 0. || v > edge {
                        continue;
                    }
                    let w = if ray[14] > 0. { layer } else { n - 1 - layer };
                    let a = (u as usize).min(n - 2);
                    let b = (v as usize).min(n - 2);
                    let i = a * su + b * sv + w * sw;
                    let tx = u - a as f32;
                    let q = mix(
                        mix(f(i), f(i + su), tx),
                        mix(f(i + sv), f(i + su + sv), tx),
                        v - b as f32,
                    );
                    let value = if mode < 2 { q.max(0.).sqrt() } else { q };
                    let s = (value.abs() * gain).min(1.);
                    // RMS combines all three components and has no zero
                    // crossings. Fade low values more to expose the interior.
                    let density = if mode < 2 { 0.4 * s * s * s } else { s * s };
                    let weight = (1. - alpha) * (opacity * density).min(1.);
                    let tint = if mode < 2 {
                        [0.03 + 0.97 * s * s, 0.52 + 0.42 * s, 1. - 0.68 * s * s]
                    } else if value < 0. {
                        [1., 0.13 + 0.30 * s, 0.30 + 0.15 * s]
                    } else {
                        [0.08 + 0.24 * s, 0.6 + 0.32 * s, 1.]
                    };
                    for k in 0..3 {
                        rgb[k] += weight * tint[k]
                    }
                    alpha += weight;
                    if alpha > 0.9999 {
                        break;
                    }
                }
                // ImageData takes straight alpha. Round like RGBA8Unorm.
                let color = rgb.map(|v| (v * 255. / alpha.max(0.00001) + 0.5) as u8);
                self.image[row * size + col] =
                    [color[0], color[1], color[2], (alpha * 255. + 0.5) as u8];
            }
        }
    }
}
