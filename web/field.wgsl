struct Frame { f: array<vec4f,16> };
@group(0) @binding(0) var<uniform> u: Frame;
@group(0) @binding(1) var<storage,read_write> electric: array<vec2f>;
@group(0) @binding(2) var<storage,read_write> magnetic: array<f32>;
@group(0) @binding(3) var<storage,read> tags: array<u32>;
@group(0) @binding(4) var<storage,read> table: array<vec4f>;
@group(0) @binding(5) var<storage,read_write> stats: array<vec4f>;
@group(0) @binding(6) var<storage,read_write> traces: array<f32>;
@group(0) @binding(7) var<storage,read_write> circle: array<f32>;

fn coeff(p:vec2u,n:u32,tag:u32)->vec4f {
    let d=min(min(p.x,p.y),n-1u-max(p.x,p.y));
    return table[4u*min(d,n/12u)+(tag&3u)];
}
fn drive(tag:u32)->f32 {
    let k=((tag>>8u)&255u)-1u;
    return u.f[5u+k/4u][k%4u];
}
fn component(j:u32)->f32 {
    switch u32(u.f[0].y) {
        case 1u:{return electric[j].x;}
        case 2u:{return electric[j].y;}
        default:{return magnetic[j];}
    }
}
// All four grid sizes divide evenly by the selected workgroup size.
@compute @workgroup_size(WX,WY)
fn update_e(@builtin(global_invocation_id) gid:vec3u) {
    let n=u32(u.f[0].x);
    if (min(gid.x,gid.y)==0u || max(gid.x,gid.y)>=n-1u){return;}
    let j=gid.y*n+gid.x;
    let tag=tags[j];
    let c=coeff(gid.xy,n,tag);
    let hz=magnetic[j];
    let curl=vec2f(magnetic[j+n]-hz,hz-magnetic[j+1u]);
    if ((tag&3u)==1u) {
        let w=stats[j].w;
        stats[j].w=w+u.f[1].z*(dot(curl,curl)-w);
    }
    var v=c.x*electric[j]+c.y*curl;
    switch (tag>>16u) {
        case 1u:{v.x=drive(tag);}
        case 2u:{v.y=drive(tag);}
        default:{}
    }
    electric[j]=v;
}

@compute @workgroup_size(WX,WY)
fn update_h(@builtin(global_invocation_id) gid:vec3u) {
    let n=u32(u.f[0].x);
    if (min(gid.x,gid.y)==0u || max(gid.x,gid.y)>=n-1u){return;}
    let j=gid.y*n+gid.x;
    let tag=tags[j];
    let c=coeff(gid.xy,n,tag);
    let e=electric[j];
    let curl=(e.x-electric[j-n].x)-(e.y-electric[j-1u].y);
    var hz=c.z*magnetic[j]+c.w*curl;
    if ((tag&3u)==1u && tags[j-1u]==1u && tags[j-n]==1u) {hz=0.;}
    if ((tag&0xffff00u)!=0u && (tag>>16u)==0u) {hz+=drive(tag);}
    magnetic[j]=hz;
    if(u.f[0].z>0.) {
        var v=hz;
        if(u.f[0].y==1.){v=e.x;}
        if(u.f[0].y==2.){v=e.y;}
        let s=stats[j];
        let sample_value=vec4f(v*v,v*u.f[1].x,v*u.f[1].y,s.w);
        stats[j]=s+u.f[1].z*(sample_value-s);
    }
}
@compute @workgroup_size(8)
fn sample_probe(@builtin(global_invocation_id) gid:vec3u) {
    let k=gid.x;
    if(k>=u32(u.f[2].x)){return;}
    let j=u32(u.f[3u+k/4u][k%4u]);
    traces[k*512u+u32(u.f[1].w)]=component(j);
}
@compute @workgroup_size(64)
fn sample_circle(@builtin(global_invocation_id) gid:vec3u) {
    if (gid.x>=360u){return;}
    let a=f32(gid.x)*6.283185307/360.;
    let p=vec2u(clamp(round(u.f[9].xy+u.f[9].z*vec2f(cos(a),sin(a))),vec2f(0.),vec2f(u.f[0].x-1.)));
    circle[gid.x]=stats[p.y*u32(u.f[0].x)+p.x].x;
}

