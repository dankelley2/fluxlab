struct Display {
    n: u32,
    normal: u32,
    layer: u32,
    mode: u32,
    gain: f32,
    size: f32,
    opacity: f32,
    axis: u32,
    origin: vec4f,
    du: vec4f,
    dv: vec4f,
    march: vec4f,
}
@group(0) @binding(0) var<uniform> view: Display;
@group(0) @binding(1) var<storage, read> e: array<vec4f>;
@group(0) @binding(2) var<storage, read> h: array<vec4f>;
@group(0) @binding(3) var<storage, read> eHi: array<vec4f>;
@group(0) @binding(4) var<storage, read> hHi: array<vec4f>;
override split: u32;

@vertex fn vertex(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
    let xy = array(vec2f(-1,-1), vec2f(3,-1), vec2f(-1,3));
    return vec4f(xy[i],0,1);
}

fn sampleField(i: u32, lane: u32) -> f32 {
    if (i>=split) {
        if (view.mode==1 || view.mode>=5) { return hHi[i-split][lane]; }
        return eHi[i-split][lane];
    }
    if (view.mode==1 || view.mode>=5) { return h[i][lane]; }
    return e[i][lane];
}

// Each step moves through one layer of the cube on the dominant axis.
// Interpolate signed samples (or mean square) before mapping to color.
fn volume(pixel: vec2f) -> vec4f {
    let n = view.n;
    let uv = pixel/view.size - 0.5;
    let start = view.origin.xy + view.du.xy*uv.x + view.dv.xy*uv.y;
    let strides = vec3u(1,n,n*n);
    let su = strides[(view.axis+1)%3];
    let sv = strides[(view.axis+2)%3];
    let sw = strides[view.axis];
    let lane = select((view.mode-2)%3,3u,view.mode<2);
    var alpha = 0.0;
    var rgb = vec3f(0);
    for (var l=0u; l<n; l++) {
        let p = start + f32(l)*view.march.xy;
        if (any(p<vec2f(0)) || any(p>vec2f(f32(n-1)))) { continue; }
        let w = select(n-1-l,l,view.march.z>0);
        let ij = min(vec2u(p),vec2u(n-2));
        let i = ij.x*su + ij.y*sv + w*sw;
        let t = p-vec2f(ij);
        let a = mix(sampleField(i,lane),sampleField(i+su,lane),t.x);
        let b = mix(sampleField(i+sv,lane),sampleField(i+su+sv,lane),t.x);
        var value = mix(a,b,t.y);
        if (view.mode<2) { value=sqrt(max(0.0,value)); }
        let s = min(abs(value)*view.gain,1.0);
        var tint = select(vec3f(0.08+0.24*s,0.6+0.32*s,1),
                          vec3f(1,0.13+0.3*s,0.3+0.15*s),value<0);
        if (view.mode<2) { tint=vec3f(0.03+0.97*s*s,0.52+0.42*s,1-0.68*s*s); }
        let density = select(s*s,0.4*s*s*s,view.mode<2);
        let weight = (1-alpha)*min(view.opacity*density,1.0);
        rgb += weight*tint;
        alpha += weight;
        if (alpha>0.9999) { break; }
    }
    return vec4f(rgb/max(alpha,0.00001),alpha);
}

@fragment fn slice(@builtin(position) p: vec4f) -> @location(0) vec4f {
    if (view.size>0.0) { return volume(p.xy); }
    let n = view.n;
    let u = u32(p.x);
    let v = n-1-u32(p.y);
    let w = view.layer;
    let indices = vec3u(w+n*(u+n*v), u+n*(w+n*v), u+n*(v+n*w));
    let i = indices[view.normal];
    let mode = view.mode;
    var value = sampleField(i,select((mode-2)%3,3u,mode<2));
    if (mode<2) { value = sqrt(max(value,0.0)); }
    let a = min(1.0,sqrt(abs(value)*view.gain));
    var tint = select(vec3f(0.14,0.83,1),vec3f(1,0.26,0.38),value<0.0);
    if (mode<2) { tint=vec3f(0.05+0.9*a*a*a,0.9,1-0.65*a*a); }
    return vec4f(tint*a,1);
}
