use crate::{material::Grid, oscillator::*};
#[derive(Default)]
pub struct Solver {
    pub x: Vec<f32>,
    pub y: Vec<f32>,
    pub h: Vec<f32>,
    pub power: Vec<f32>,
    pub i: Vec<f32>,
    pub q: Vec<f32>,
    pub wire_power: Vec<f32>,
    metal: Vec<usize>,
    ax: Vec<f32>,
    bx: Vec<f32>,
    ah: Vec<f32>,
    bh: Vec<f32>,
}
impl Solver {
    pub fn prepare(&mut self, g: &Grid) {
        let n = g.n;
        let size = n * n;
        for field in [
            &mut self.x,
            &mut self.y,
            &mut self.h,
            &mut self.power,
            &mut self.i,
            &mut self.q,
            &mut self.wire_power,
            &mut self.ax,
            &mut self.bx,
            &mut self.ah,
            &mut self.bh,
        ] {
            field.resize(size, 0.);
        }
        self.metal.clear();
        for j in 0..size {
            let (x, y) = (j % n, j / n);
            let d = x.min(y).min(n - x - 1).min(n - y - 1).min(n / 12);
            let [a, b, c, e] = g.lut[d * 4 + (g.cells[j] & 3) as usize];
            self.ax[j] = a;
            self.bx[j] = b;
            self.ah[j] = c;
            self.bh[j] = e;
            if b == 0. {
                self.x[j] = 0.;
                self.y[j] = 0.;
                if d > 0 {
                    self.metal.push(j);
                    // Do not trap a static field inside freshly painted solid metal.
                    if g.cells[j - 1] == 1 && g.cells[j - n] == 1 {
                        self.h[j] = 0.;
                    }
                }
            }
        }
    }
    pub fn clear_stats(&mut self) {
        self.power.fill(0.);
        self.wire_power.fill(0.);
        self.i.fill(0.);
        self.q.fill(0.);
    }
    pub fn reset(&mut self) {
        self.clear_stats();
        self.x.fill(0.);
        self.y.fill(0.);
        self.h.fill(0.);
    }
    pub fn field(&self, c: usize) -> &[f32] {
        match c {
            1 => &self.x,
            2 => &self.y,
            _ => &self.h,
        }
    }
    // Yee leapfrog: forward differences on the E edges, adjoint backward
    // differences at H centers. The outermost ring is held at zero.
    pub fn step(&mut self, n: usize, clk: &Clock, p: &[f32; 64], samples: &mut [f32]) {
        let end = n * (n - 1);
        // Validate dimensions before entering the unchecked SIMD loads.
        assert!(n >= 4 && n % 4 == 0);
        let size = n.checked_mul(n).unwrap();
        for len in [
            self.x.len(),
            self.y.len(),
            self.h.len(),
            self.ax.len(),
            self.bx.len(),
            self.ah.len(),
            self.bh.len(),
        ] {
            assert_eq!(len, size);
        }
        let (x, y, h) = (&mut self.x, &mut self.y, &mut self.h);
        // The curl term suppressed by the perfect conductor is proportional
        // to its sheet current. Accumulate both components at the E update.
        for &j in &self.metal {
            let jx = h[j + n] - h[j];
            let jy = h[j] - h[j + 1];
            let mean = &mut self.wire_power[j];
            *mean += p[6] * (jx * jx + jy * jy - *mean);
        }
        let (a, b) = (&self.ax, &self.bx);
        #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
        unsafe {
            use std::arch::wasm32::*;
            macro_rules! get {
                ($f:expr,$i:expr) => {
                    v128_load($f.as_ptr().add($i).cast())
                };
            }
            macro_rules! put {
                ($f:expr,$i:expr,$v:expr) => {
                    v128_store($f.as_mut_ptr().add($i).cast(), $v)
                };
            }
            // n is a multiple of four. All loads, including the unaligned
            // neighbors, remain inside the zero-padded top/bottom rows.
            for j in (n..end).step_by(4) {
                let aa = get!(a, j);
                let bb = get!(b, j);
                let hz = get!(h, j);
                let ex = f32x4_add(
                    f32x4_mul(aa, get!(x, j)),
                    f32x4_mul(bb, f32x4_sub(get!(h, j + n), hz)),
                );
                let ey = f32x4_sub(
                    f32x4_mul(aa, get!(y, j)),
                    f32x4_mul(bb, f32x4_sub(get!(h, j + 1), hz)),
                );
                put!(x, j, ex);
                put!(y, j, ey);
            }
        }
        #[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
        for j in n..end {
            x[j] = a[j] * x[j] + b[j] * (h[j + n] - h[j]);
            y[j] = a[j] * y[j] - b[j] * (h[j + 1] - h[j]);
        }
        for j in (n..end).step_by(n) {
            x[j] = 0.;
            y[j] = 0.;
            x[j + n - 1] = 0.;
            y[j + n - 1] = 0.;
        }
        for (k, s) in clk.sources.iter().enumerate() {
            match s.axis {
                1 => x[s.index] = p[20 + k],
                2 => y[s.index] = p[20 + k],
                _ => {}
            }
        }
        let (a, b) = (&self.ah, &self.bh);
        #[cfg(all(target_arch = "wasm32", target_feature = "simd128"))]
        unsafe {
            use std::arch::wasm32::*;
            macro_rules! get {
                ($f:expr,$i:expr) => {
                    v128_load($f.as_ptr().add($i).cast())
                };
            }
            for j in (n..end).step_by(4) {
                let dx = f32x4_sub(get!(x, j), get!(x, j - n));
                let dy = f32x4_sub(get!(y, j), get!(y, j - 1));
                let hz = f32x4_add(
                    f32x4_mul(get!(a, j), get!(h, j)),
                    f32x4_mul(get!(b, j), f32x4_sub(dx, dy)),
                );
                v128_store(h.as_mut_ptr().add(j).cast(), hz);
            }
        }
        #[cfg(not(all(target_arch = "wasm32", target_feature = "simd128")))]
        for j in n..end {
            h[j] = a[j] * h[j] + b[j] * ((x[j] - x[j - n]) - (y[j] - y[j - 1]));
        }
        for j in (n..end).step_by(n) {
            h[j] = 0.;
            h[j + n - 1] = 0.;
        }
        for (k, s) in clk.sources.iter().enumerate() {
            if s.axis == 0 {
                h[s.index] += p[20 + k];
            }
        }
        let f = match p[1] as u32 {
            1 => x,
            2 => y,
            _ => h,
        };
        if p[2] > 0. {
            for j in 0..n * n {
                let v = f[j];
                let w = p[6];
                self.power[j] += w * (v * v - self.power[j]);
                if p[2] == 2. {
                    self.i[j] += w * (v * p[4] - self.i[j]);
                    self.q[j] += w * (v * p[5] - self.q[j]);
                }
            }
        }
        for (k, &j) in clk.probes.iter().enumerate() {
            samples[k * PERIOD + p[7] as usize] = f[j];
        }
    }
    pub fn polar(&self, n: usize, out: &mut [f32], cx: f32, cy: f32, r: f32) {
        for (k, v) in out.iter_mut().enumerate() {
            let t = k as f32 * std::f32::consts::TAU / ANGLES as f32;
            let x = (cx + r * t.cos()).round() as usize;
            let y = (cy + r * t.sin()).round() as usize;
            *v = self.power[y.min(n - 1) * n + x.min(n - 1)];
        }
    }
}
