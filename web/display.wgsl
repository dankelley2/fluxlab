struct Frame { f:array<vec4f,16> };
@group(0) @binding(0) var<uniform> u:Frame;
@group(0) @binding(1) var<storage,read> electric:array<vec2f>;
@group(0) @binding(2) var<storage,read> magnetic:array<f32>;
@group(0) @binding(3) var<storage,read> tags:array<u32>;
@group(0) @binding(4) var<storage,read> palette:array<u32>;
@group(0) @binding(5) var<storage,read> stats:array<vec4f>;

@vertex fn vertex(@builtin(vertex_index) i:u32)->@builtin(position) vec4f {
    let p=array<vec2f,3>(vec2f(-1.,-1.),vec2f(-1.,3.),vec2f(3.,-1.));
    return vec4f(p[i],0.,1.);
}
@fragment fn fragment(@builtin(position) pos:vec4f)->@location(0) vec4f {
    let j=u32(pos.y)*u32(u.f[0].x)+u32(pos.x);
    let m=tags[j]&3u;
    let gain=u.f[0].w;
    if (m==1u){
        let n=u32(u.f[0].x);
        if (u.f[2].z==0. || min(pos.x,pos.y)<1. || max(pos.x,pos.y)>=f32(n-1u)){
            return unpack4x8unorm(0xffe4d8c9u);
        }
        var base=6144u;
        var a=0.;
        if(u.f[2].z==2.) {
            a=sqrt(max(0.,stats[j].w))*gain;
        } else {
            let x=magnetic[j+n]-magnetic[j];
            let y=magnetic[j]-magnetic[j+1u];
            let dominant=select(y,x,abs(x)>abs(y));
            base=select(4096u,5120u,dominant<0.);
            a=abs(dominant)*gain;
        }
        return unpack4x8unorm(palette[base+u32(1023.*a*inverseSqrt(1.+a*a))]);
    }
    var k=0u;
    switch u32(u.f[0].z){
        case 0u:{
            var v=magnetic[j];
            if (u.f[0].y==1.){v=electric[j].x;}
            if (u.f[0].y==2.){v=electric[j].y;}
            let a=v*gain;
            k=select(0u,1024u,a<0.)+u32(1023.*abs(a)*inverseSqrt(1.+a*a));
        }
        case 2u:{
            let s=stats[j];
            if(abs(s.y)+abs(s.z)>=0.00025){k=3072u+u32((atan2(s.z,s.y)/6.283185307+0.5)*1023.);}
        }
        default:{
            var v=sqrt(max(0.,stats[j].x))*gain;
            if(u.f[2].y>0.){v=log2(1.+v*99.)/6.64385619;}
            k=2048u+u32(1023.*min(1.,v));
        }
    }
    var color=unpack4x8unorm(palette[k]);
    if(u.f[2].w>0.){color=vec4f(color.rgb*0.25,1.);}
    if(m>=2u){color=mix(color,unpack4x8unorm(select(0xffb75394u,0xffe6894au,m==2u)),0.25);}
    return color;
}
