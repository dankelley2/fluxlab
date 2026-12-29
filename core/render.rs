use crate::{material::Grid, solver::Solver};
fn pack(c: [f32; 3]) -> u32 {
    let mut color = 0xff000000;
    for (k, v) in c.iter().enumerate() {
        color |= (v.clamp(0., 255.) as u32) << (8 * k);
    }
    color
}
fn gradient(stops: &[[f32; 3]], t: f32) -> u32 {
    let a = t.clamp(0., 0.99999) * (stops.len() - 1) as f32;
    let k = a as usize;
    pack(std::array::from_fn(|i| {
        stops[k][i] + (stops[k + 1][i] - stops[k][i]) * (a - k as f32)
    }))
}
pub fn palette() -> Vec<u32> {
    let mut colors = vec![0; 7168];
    let base = [6., 11., 20.];
    for k in 0..1024 {
        let t = k as f32 / 1023.;
        let silver = [160., 174., 194.];
        colors[k + 4096] = gradient(&[silver, [74., 242., 175.], [174., 255., 101.]], t);
        colors[k + 5120] = gradient(&[silver, [255., 137., 59.], [255., 223., 85.]], t);
        colors[k + 6144] = gradient(
            &[
                [83., 104., 132.],
                [184., 128., 255.],
                [255., 126., 77.],
                [255., 247., 117.],
            ],
            t,
        );
        colors[k] = gradient(
            &[
                base,
                [10., 28., 54.],
                [12., 74., 132.],
                [13., 157., 210.],
                [56., 226., 245.],
                [193., 255., 255.],
            ],
            t,
        );
        colors[k + 1024] = gradient(
            &[
                base,
                [42., 20., 48.],
                [114., 32., 81.],
                [215., 53., 100.],
                [255., 109., 121.],
                [255., 221., 181.],
            ],
            t,
        );
        colors[k + 2048] = gradient(
            &[
                base,
                [39., 29., 92.],
                [47., 68., 181.],
                [13., 174., 211.],
                [62., 236., 171.],
                [253., 233., 100.],
                [255., 108., 43.],
            ],
            t,
        );
        colors[k + 3072] = gradient(
            &[
                [253., 80., 118.],
                [255., 201., 80.],
                [51., 237., 158.],
                [47., 197., 247.],
                [79., 98., 244.],
                [218., 82., 234.],
                [253., 80., 118.],
            ],
            t,
        );
    }
    colors
}
pub fn draw(
    grid: &Grid,
    solver: &Solver,
    out: &mut Vec<u32>,
    colors: &[u32],
    c: usize,
    mode: u32,
    gain: f32,
    log: bool,
    wire: u32,
    dim: bool,
) {
    let field = solver.field(c);
    out.resize(field.len(), 0);
    for (j, v) in out.iter_mut().enumerate() {
        let m = grid.cells[j] & 3;
        if m == 1 {
            let n = grid.n;
            *v = if wire == 0 || j < n || j >= n * (n - 1) || j % n == 0 || j % n == n - 1 {
                0xffe4d8c9
            } else {
                let (base, value) = if wire == 2 {
                    (6144, solver.wire_power[j].sqrt())
                } else {
                    let h = &solver.h;
                    let x = h[j + n] - h[j];
                    let y = h[j] - h[j + 1];
                    let dominant = if x.abs() > y.abs() { x } else { y };
                    (if dominant < 0. { 5120 } else { 4096 }, dominant.abs())
                };
                let a = value * gain;
                colors[base + (1023. * a / (1. + a * a).sqrt()) as usize]
            };
            continue;
        }
        let ix = match mode {
            1 | 3 => {
                let mut u = solver.power[j].sqrt() * gain;
                if log {
                    u = (1. + u * 99.).log10() * 0.5;
                }
                2048 + (1023. * u.min(1.)) as usize
            }
            2 => {
                if solver.i[j].abs() + solver.q[j].abs() < 0.00025 {
                    0
                } else {
                    3072 + ((solver.q[j].atan2(solver.i[j]) / std::f32::consts::TAU + 0.5) * 1023.)
                        as usize
                }
            }
            _ => {
                let a = field[j] * gain;
                (if a < 0. { 1024 } else { 0 }) + (1023. * a.abs() / (1. + a * a).sqrt()) as usize
            }
        };
        let color = if dim {
            (colors[ix] & 0xfcfcfc) / 4 | 0xff000000
        } else {
            colors[ix]
        };
        *v = if m >= 2 {
            let tint = if m == 2 { 0xffe6894a } else { 0xffb75394 };
            (color & 0xfffcfcfc) / 4 * 3 + (tint & 0xfffcfcfc) / 4 | 0xff000000
        } else {
            color
        };
    }
}
