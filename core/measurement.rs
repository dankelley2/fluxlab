use crate::oscillator::PERIOD;
use std::f32::consts::TAU;

// Rotate the circular trace, demodulate against the master, and perform
// a Hann-windowed radix-2 FFT. Output: trace, one-sided amplitudes, metrics.
pub fn analyze(
    samples: &[f32],
    out: &mut [f32],
    pos: usize,
    length: usize,
    phase: f32,
    delta: f32,
) {
    let mut re = [0.; PERIOD];
    let mut im = [0.; PERIOD];
    let mut sum = 0.;
    let mut i = 0.;
    let mut q = 0.;
    // Prefer a whole number of periods in the lock-in estimate.
    let period = TAU / delta;
    let span =
        (((length as f32 / period).floor() * period).round() as usize).clamp(1, length.max(1));
    for k in 0..PERIOD {
        let v = samples[(k + pos) % PERIOD];
        out[k] = v;
        if k >= PERIOD - span {
            let t = phase - (PERIOD - 1 - k) as f32 * delta;
            sum += v * v;
            i += v * t.sin();
            q += v * t.cos();
        }
        let j = k.reverse_bits() >> (usize::BITS - PERIOD.trailing_zeros());
        re[j] = v * 0.5 * (1. - (TAU * k as f32 / PERIOD as f32).cos());
    }
    let mut len = 2;
    while len <= PERIOD {
        for j in 0..len / 2 {
            let (s, c) = (-TAU * j as f32 / len as f32).sin_cos();
            for a in (j..PERIOD).step_by(len) {
                let b = a + len / 2;
                let x = re[b] * c - im[b] * s;
                let y = re[b] * s + im[b] * c;
                re[b] = re[a] - x;
                im[b] = im[a] - y;
                re[a] += x;
                im[a] += y;
            }
        }
        len *= 2;
    }
    for k in 0..PERIOD / 2 {
        out[PERIOD + k] = re[k].hypot(im[k]) * 4. / PERIOD as f32;
    }
    out[768] = out[PERIOD - 1];
    out[769] = (sum / span as f32).sqrt();
    out[770] = if i.hypot(q) / span as f32 > 0.00005 {
        q.atan2(i).to_degrees()
    } else {
        f32::NAN
    };
    // Estimate the peak between adjacent Hann-windowed FFT bins. Skip DC.
    let bins = &out[512..768];
    let mut k = 1;
    for j in 2..bins.len() - 1 {
        if bins[j] > bins[k] {
            k = j;
        }
    }
    let (a, b, c) = (bins[k - 1], bins[k], bins[k + 1]);
    out[771] = if b > 1e-6 {
        k as f32 + (2. * (c - a) / (a + 2. * b + c)).clamp(-0.5, 0.5)
    } else {
        f32::NAN
    };
}
