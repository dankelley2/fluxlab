use crate::COURANT;
pub struct Grid {
    pub n: usize,
    pub cells: Vec<u32>,
    pub lut: Vec<[f32; 4]>,
    pub stamps: Vec<(usize, u32)>,
    pub eps: f32,
    pub mu: f32,
    pub sigma: f32,
}

impl Grid {
    pub fn new(n: usize) -> Self {
        let mut g = Self {
            n,
            cells: vec![0; n * n],
            lut: vec![[0.; 4]; (n / 12 + 1) * 4],
            stamps: Vec::with_capacity(24),
            eps: 4.,
            mu: 1.,
            sigma: 0.,
        };
        g.rebuild();
        g
    }
    // E in V/m, H scaled by Z0, normalized cell length. Loss uses a
    // time-centered conductivity term. Match E and H losses in the sponge.
    pub fn rebuild(&mut self) {
        let width = self.n / 12;
        for d in 0..=width {
            let loss = 0.53 * (256. / self.n as f32) * (1. - d as f32 / width as f32).powi(3);
            for kind in 0..4 {
                let (eps, mu, sigma) = if kind == 2 {
                    (self.eps, self.mu, self.sigma)
                } else {
                    (1., 1., 0.)
                };
                let h = 0.5 * (loss + if kind == 3 { 0.32 } else { 0. });
                let e = h + 0.5 * COURANT * 376.7303 * (2.56 / self.n as f32) * sigma / eps;
                let ce = if kind == 1 { 0. } else { 1. / (1. + e) };
                self.lut[4 * d + kind] = [
                    (1. - e) * ce,
                    COURANT * ce / eps,
                    (1. - h) / (1. + h),
                    COURANT / (mu * (1. + h)),
                ];
            }
        }
    }
    pub fn unstamp(&mut self) {
        for (i, old) in self.stamps.drain(..).rev() {
            self.cells[i] = old;
        }
    }
    pub fn stamp(&mut self, i: usize, tag: u32) {
        if i >= self.cells.len() {
            return;
        }
        self.stamps.push((i, self.cells[i]));
        self.cells[i] = tag;
    }
    fn disk(&mut self, m: u32, r: i32, x: i32, y: i32) {
        let n = self.n as i32;
        for j in (y - r).max(0)..=(y + r).min(n - 1) {
            let dx = ((r * r - (j - y) * (j - y)) as f32).sqrt() as i32;
            let a = (x - dx).max(0);
            let b = (x + dx).min(n - 1);
            if a <= b {
                self.cells[(j * n + a) as usize..=(j * n + b) as usize].fill(m);
            }
        }
    }
    fn line(&mut self, m: u32, r: i32, mut x: i32, mut y: i32, a: i32, b: i32) {
        let dx = (a - x).abs();
        let dy = -(b - y).abs();
        let sx = (a - x).signum();
        let sy = (b - y).signum();
        let mut err = dx + dy;
        loop {
            self.disk(m, r, x, y);
            if x == a && y == b {
                break;
            }
            let dbl = 2 * err;
            if dbl >= dy {
                err += dy;
                x += sx;
            }
            if dbl <= dx {
                err += dx;
                y += sy;
            }
        }
    }
    pub fn paint(&mut self, shape: u32, m: u32, r: i32, x: i32, y: i32, a: i32, b: i32) {
        let n = self.n;
        if m > 3 || !(0..=128).contains(&r) || [x, y, a, b].iter().any(|&k| k < 0 || k >= n as i32)
        {
            return;
        }
        match shape {
            2 => {
                self.line(m, r, x, y, a, y);
                self.line(m, r, x, b, a, b);
                self.line(m, r, x, y, x, b);
                self.line(m, r, a, y, a, b);
            }
            3 => {
                let radius = (((a - x).pow(2) + (b - y).pow(2)) as f32).sqrt().round() as i32;
                let (mut u, mut v, mut err) = (radius, 0, 1 - radius);
                while u >= v {
                    for (dx, dy) in [
                        (u, v),
                        (v, u),
                        (-u, v),
                        (-v, u),
                        (-u, -v),
                        (-v, -u),
                        (u, -v),
                        (v, -u),
                    ] {
                        self.disk(m, r, x + dx, y + dy);
                    }
                    v += 1;
                    if err < 0 {
                        err += 2 * v + 1;
                    } else {
                        u -= 1;
                        err += 2 * (v - u) + 1;
                    }
                }
            }
            4 => {
                let start = y as usize * n + x as usize;
                let old = self.cells[start];
                if old == m {
                    return;
                }
                let mut stack = vec![start];
                self.cells[start] = m;
                while let Some(i) = stack.pop() {
                    let mut push = |j| {
                        if self.cells[j] == old {
                            self.cells[j] = m;
                            stack.push(j);
                        }
                    };
                    if i % n > 0 {
                        push(i - 1);
                    }
                    if i % n < n - 1 {
                        push(i + 1);
                    }
                    if i >= n {
                        push(i - n);
                    }
                    if i < n * (n - 1) {
                        push(i + n);
                    }
                }
            }
            _ => self.line(m, r, x, y, a, b),
        }
    }
}
