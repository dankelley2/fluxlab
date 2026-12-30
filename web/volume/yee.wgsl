struct Cell {
    mask: u32,
    decay: f32,
}
@group(0) @binding(0) var<uniform> step: vec4f;
@group(0) @binding(1) var<storage, read> mat: array<Cell>;
@group(0) @binding(2) var<storage, read_write> e: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> h: array<vec4f>;

fn sample(v: vec3f, old: f32) -> vec4f {
    return vec4f(v, old + step.z * (dot(v,v)-old));
}

@compute @workgroup_size(8,4,4)
fn magnetic(@builtin(global_invocation_id) p: vec3u) {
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
    let n = u32(step.x);
    if (any(p == vec3u(0)) || any(p >= vec3u(n-1))) { return; }
    let i = p.x + n*(p.y+n*p.z);
    let dx = h[i].xyz - h[i-1].xyz;
    let dy = h[i].xyz - h[i-n].xyz;
    let dz = h[i].xyz - h[i-n*n].xyz;
    let curl = vec3f(dy.z-dz.y, dz.x-dx.z, dx.y-dy.x);
    let m = vec3u(mat[i].mask);
    let drive = (m & vec3u(8,16,32)) != vec3u(0);
    let metal = (m & vec3u(1,2,4)) != vec3u(0);
    let v = mat[i].decay * (e[i].xyz + step.w * curl);
    e[i] = sample(select(select(v,vec3f(step.y),drive),vec3f(0),metal),e[i].w);
}
