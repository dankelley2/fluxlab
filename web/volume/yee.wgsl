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
    let dx = e[i+1].xyz - e[i].xyz;
    let dy = e[i+n].xyz - e[i].xyz;
    let dz = e[i+n*n].xyz - e[i].xyz;
    let curl = vec3f(dy.z-dz.y, dz.x-dx.z, dx.y-dy.x);
    let v = mat[i].decay * (h[i].xyz - step.w * curl);
    h[i] = sample(v,h[i].w);
}

@compute @workgroup_size(8,4,4)
fn electric(@builtin(global_invocation_id) p: vec3u) {
    let step = drive.step;
    let n = u32(step.x);
    if (any(p == vec3u(0)) || any(p >= vec3u(n-1))) { return; }
    let i = p.x + n*(p.y+n*p.z);
    let dx = h[i].xyz - h[i-1].xyz;
    let dy = h[i].xyz - h[i-n].xyz;
    let dz = h[i].xyz - h[i-n*n].xyz;
    let curl = vec3f(dy.z-dz.y, dz.x-dx.z, dx.y-dy.x);
    let m = mat[i].mask;
    let metal = (vec3u(m) & vec3u(1,2,4)) != vec3u(0);
    var v = mat[i].decay * (e[i].xyz + step.w * curl);
    if ((m & 8u) != 0u) { v.x = source(m,6u); }
    if ((m & 16u) != 0u) { v.y = source(m,10u); }
    if ((m & 32u) != 0u) { v.z = source(m,14u); }
    e[i] = sample(select(v,vec3f(0),metal),e[i].w);
}
