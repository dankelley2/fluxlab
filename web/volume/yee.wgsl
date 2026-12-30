struct Cell {
    mask: u32,
    decay: f32,
}
struct Drive {
    step: vec4f,
    samples: array<vec4f,4>,
}
@group(0) @binding(0) var<uniform> drive: Drive;
@group(0) @binding(1) var<storage, read> mat: array<Cell>;
@group(0) @binding(2) var<storage, read_write> e: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> h: array<vec4f>;
@group(0) @binding(4) var<storage, read_write> eHi: array<vec4f>;
@group(0) @binding(5) var<storage, read_write> hHi: array<vec4f>;
override split: u32;

// Select by the absolute neighbor index so curls span the buffer seam.
fn electricAt(i:u32) -> vec4f {
    if (i>=split) {return eHi[i-split];}
    return e[i];
}
fn magneticAt(i:u32) -> vec4f {
    if (i>=split) {return hHi[i-split];}
    return h[i];
}

fn sample(v: vec3f, old: f32) -> vec4f {
    return vec4f(v, old + drive.step.z * (dot(v,v)-old));
}

fn source(mask: u32, shift: u32) -> f32 {
    let id = (mask >> shift) & 15u;
    return drive.samples[id / 4u][id % 4u];
}

@compute @workgroup_size(8,4,4)
fn magnetic(@builtin(global_invocation_id) p: vec3u) {
    let step = drive.step;
    let n = u32(step.x);
    if (any(p == vec3u(0)) || any(p >= vec3u(n-1))) { return; }
    let i = p.x + n*(p.y+n*p.z);
    let here = electricAt(i).xyz;
    let dx = electricAt(i+1).xyz - here;
    let dy = electricAt(i+n).xyz - here;
    let dz = electricAt(i+n*n).xyz - here;
    let curl = vec3f(dy.z-dz.y, dz.x-dx.z, dx.y-dy.x);
    let old = magneticAt(i);
    let v = sample(mat[i].decay * (old.xyz - step.w * curl), old.w);
    if (i>=split) {hHi[i-split]=v;} else {h[i]=v;}
}

@compute @workgroup_size(8,4,4)
fn electric(@builtin(global_invocation_id) p: vec3u) {
    let step = drive.step;
    let n = u32(step.x);
    if (any(p == vec3u(0)) || any(p >= vec3u(n-1))) { return; }
    let i = p.x + n*(p.y+n*p.z);
    let here = magneticAt(i).xyz;
    let dx = here - magneticAt(i-1).xyz;
    let dy = here - magneticAt(i-n).xyz;
    let dz = here - magneticAt(i-n*n).xyz;
    let curl = vec3f(dy.z-dz.y, dz.x-dx.z, dx.y-dy.x);
    let m = mat[i].mask;
    let metal = (vec3u(m) & vec3u(1,2,4)) != vec3u(0);
    let old = electricAt(i);
    var v = mat[i].decay * (old.xyz + step.w * curl);
    if ((m & 8u) != 0u) { v.x = source(m,6u); }
    if ((m & 16u) != 0u) { v.y = source(m,10u); }
    if ((m & 32u) != 0u) { v.z = source(m,14u); }
    let result = sample(select(v,vec3f(0),metal),old.w);
    if (i>=split) {eHi[i-split]=result;} else {e[i]=result;}
}
