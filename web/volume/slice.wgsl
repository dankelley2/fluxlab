struct Display {
    n: u32,
    normal: u32,
    layer: u32,
    mode: u32,
    gain: f32,
}
@group(0) @binding(0) var<uniform> view: Display;
@group(0) @binding(1) var<storage, read> e: array<vec4f>;
@group(0) @binding(2) var<storage, read> h: array<vec4f>;

@vertex fn vertex(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
    let xy = array(vec2f(-1,-1), vec2f(3,-1), vec2f(-1,3));
    return vec4f(xy[i],0,1);
}

@fragment fn slice(@builtin(position) p: vec4f) -> @location(0) vec4f {
    let n = view.n;
    let u = u32(p.x);
    let v = n-1-u32(p.y);
    let w = view.layer;
    let indices = vec3u(w+n*(u+n*v), u+n*(w+n*v), u+n*(v+n*w));
    let i = indices[view.normal];
    let mode = view.mode;
    let f = select(e[i],h[i],mode==1 || mode>=5);
    var value = sqrt(max(f.w,0.0));
    if (mode>=2) { value = f[(mode-2)%3]; }
    let a = min(1.0,sqrt(abs(value)*view.gain));
    var tint = select(vec3f(0.14,0.83,1),vec3f(1,0.26,0.38),value<0.0);
    if (mode<2) { tint=vec3f(0.05+0.9*a*a*a,0.9,1-0.65*a*a); }
    return vec4f(tint*a,1);
}
