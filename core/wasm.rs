use super::*;

// Small instance-local C ABI, with borrowed buffers read synchronously
// between calls. No JS imports, no allocator activity in advance/step.
thread_local! {static WORLD:std::cell::RefCell<Option<World>>=const{std::cell::RefCell::new(None)};}
fn with<T>(f: impl FnOnce(&mut World) -> T) -> T {
    WORLD.with_borrow_mut(|w| f(w.as_mut().unwrap()))
}
#[no_mangle]
pub fn init(n: usize) {
    WORLD.with_borrow_mut(|w| {
        *w = None;
        *w = Some(World::new(n));
    });
}
#[no_mangle]
pub fn clear() {
    with(|w| {
        w.grid.unstamp();
        w.grid.cells.fill(0);
    });
}
#[no_mangle]
pub fn paint(shape: u32, m: u32, r: i32, x: i32, y: i32, a: i32, b: i32) {
    with(|w| w.grid.paint(shape, m, r, x, y, a, b));
}
#[no_mangle]
pub fn edit() {
    with(|w| {
        w.grid.unstamp();
        w.clock.sources.clear();
        w.clock.probes.clear();
    });
}
#[no_mangle]
pub fn source(x: usize, y: usize, axis: u32, phase: f64, amp: f64) -> bool {
    with(|w| {
        let n = w.grid.n;
        if w.clock.sources.len() >= MAX_SOURCES || x < 1 || x >= n - 1 || y < 1 || y >= n - 1 {
            return false;
        }
        let index = y * n + x;
        w.clock.sources.push(Source {
            index,
            axis,
            phase: phase.to_radians(),
            amp,
        });
        // Extend a one-cell slot through the thickness of a painted wire.
        // Remember every replaced PEC cell so moving the feed heals the gap.
        let mut mismatch = false;
        if axis > 0 && w.grid.cells[index] == 1 {
            let (along, across) = if axis == 1 { (1, n) } else { (n, 1) };
            // Check both axes before opening a slot. A transverse feed used
            // to erase a long section of wire. Limit ambiguous cuts to one pixel.
            let run = |stride: usize, forward: bool| {
                let limit = if stride == 1 { x } else { y };
                let room = if forward { n - 1 - limit } else { limit };
                (1..=room.min(n / 16 + 1))
                    .take_while(|k| {
                        let d = k * stride;
                        w.grid.cells[if forward { index + d } else { index - d }] == 1
                    })
                    .count()
            };
            let left = run(across, false);
            let right = run(across, true);
            let length = run(along, false) + run(along, true);
            mismatch = left + right > length;
            if left + right < length && left.max(right) <= n / 16 {
                for k in 1..=left {
                    w.grid.stamp(index - k * across, 0);
                }
                for k in 1..=right {
                    w.grid.stamp(index + k * across, 0);
                }
            }
        }
        w.grid
            .stamp(index, (w.clock.sources.len() as u32) << 8 | axis << 16);
        mismatch
    })
}
#[no_mangle]
pub fn probe(x: usize, y: usize) {
    with(|w| {
        if w.clock.probes.len() < PROBES {
            w.clock.probes.push(y * w.grid.n + x)
        }
    });
}
#[no_mangle]
pub fn tune(k: usize, phase: f64, amp: f64) {
    with(|w| {
        if let Some(s) = w.clock.sources.get_mut(k) {
            s.phase = phase.to_radians();
            s.amp = amp;
        }
    });
}
#[no_mangle]
pub fn configure(freq: f64, eps: f32, mu: f32, sigma: f32, cpu: bool) {
    with(|w| {
        w.clock.freq = freq;
        w.grid.eps = eps;
        w.grid.mu = mu;
        w.grid.sigma = sigma;
        w.grid.rebuild();
        if cpu {
            w.cpu.prepare(&w.grid);
        }
    });
}
#[no_mangle]
pub fn frequency(f: f64) {
    with(|w| w.clock.freq = f);
}
#[no_mangle]
pub fn reset() {
    with(|w| {
        w.cpu.reset();
        w.clock.steps = 0;
        w.clock.phase = 0.;
        w.samples.fill(0.);
    });
}
#[no_mangle]
pub fn clear_stats() {
    with(|w| {
        w.cpu.clear_stats();
        w.samples.fill(0.);
    });
}
#[no_mangle]
pub fn phase() -> f64 {
    with(|w| w.clock.phase)
}
#[no_mangle]
pub fn time() -> f64 {
    with(|w| w.clock.dt_ns * w.clock.steps as f64)
}
#[no_mangle]
pub fn advance(count: usize, c: usize, mode: usize, gain: f32, log: f32, cpu: bool) -> *const f32 {
    with(|w| {
        w.clock.advance(w.grid.n, count, c, mode, gain, log);
        if cpu {
            for p in &w.clock.batch[..count] {
                w.cpu.step(w.grid.n, &w.clock, p, &mut w.samples);
            }
        }
        w.clock.batch.as_ptr().cast()
    })
}
#[no_mangle]
pub fn draw(c: usize, mode: u32, gain: f32, log: bool, wire: u32, dim: bool) -> *const u32 {
    with(|w| {
        render::draw(
            &w.grid,
            &w.cpu,
            &mut w.pixels,
            &w.palette,
            c,
            mode,
            gain,
            log,
            wire,
            dim,
        );
        w.pixels.as_ptr()
    })
}
#[no_mangle]
pub fn polar(x: f32, y: f32, r: f32) -> *const f32 {
    with(|w| {
        w.cpu.polar(w.grid.n, &mut w.circle, x, y, r);
        w.circle.as_ptr()
    })
}
#[no_mangle]
pub fn analyze(id: usize, available: usize) -> *const f32 {
    with(|w| {
        measurement::analyze(
            &w.samples[id * PERIOD..][..PERIOD],
            &mut w.report,
            (w.clock.steps % PERIOD as u64) as usize,
            available.min(PERIOD),
            w.clock.phase as f32,
            (w.clock.freq * w.clock.dt_ns * std::f64::consts::TAU) as f32,
        );
        w.report.as_ptr()
    })
}
#[no_mangle]
pub fn buffer(kind: usize) -> *const u8 {
    with(|w| match kind {
        0 => w.grid.cells.as_ptr().cast(),
        1 => w.grid.lut.as_ptr().cast(),
        2 => w.palette.as_ptr().cast(),
        3 => w.samples.as_ptr().cast(),
        4 => w.clock.batch.as_ptr().cast(),
        8 => w.cpu.wire_power.as_ptr().cast(),
        k => w.cpu.field(k - 5).as_ptr().cast(),
    })
}
