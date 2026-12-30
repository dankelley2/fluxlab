use crate::volume::Volume;

thread_local! {static VOLUME:std::cell::RefCell<Option<Volume>>=const{std::cell::RefCell::new(None)};}
fn with<T>(f: impl FnOnce(&mut Volume) -> T) -> T {
    VOLUME.with_borrow_mut(|v| f(v.as_mut().unwrap()))
}
#[no_mangle]
pub fn vol_init(n: usize, cpu: bool) {
    VOLUME.with_borrow_mut(|v| {
        *v = None;
        *v = Some(Volume::new(n, cpu));
    })
}
#[no_mangle]
pub fn vol_section(n: usize, first: usize, end: usize) {
    VOLUME.with_borrow_mut(|v| *v = Some(Volume::section(n, true, first, end)))
}
#[no_mangle]
pub fn vol_magnetic(ghz: f64) {
    with(|v| v.section_magnetic(ghz))
}
#[no_mangle]
pub fn vol_pack(mode: usize) -> *mut f32 {
    with(|v| v.pack(mode))
}
#[no_mangle]
pub fn vol_reset(geometry: bool) {
    with(|v| v.reset(geometry))
}
#[no_mangle]
pub fn vol_rod(
    x: usize,
    y: usize,
    z: usize,
    u: usize,
    v: usize,
    w: usize,
    r: usize,
    gap: i32,
    feed: usize,
) -> bool {
    with(|s| s.rod([x, y, z], [u, v, w], r, usize::try_from(gap).ok(), feed))
}
#[no_mangle]
pub fn vol_shorted() -> bool {
    with(|s| s.shorted())
}
#[no_mangle]
pub fn vol_feed(id: usize, amplitude: f64, degrees: f64) {
    with(|v| v.tune(id, amplitude, degrees))
}
#[no_mangle]
pub fn vol_step(count: usize, ghz: f64) -> *const f32 {
    with(|v| {
        v.advance(count, ghz);
        v.drive.as_ptr().cast()
    })
}
#[no_mangle]
pub fn vol_time() -> f64 {
    with(|v| v.time_ns)
}
#[no_mangle]
pub fn vol_buffer(kind: usize) -> *const u8 {
    with(|v| match kind {
        0 => v.cells.as_ptr().cast(),
        1 => v.e.as_ptr().cast(),
        2 => v.h.as_ptr().cast(),
        _ => std::ptr::null(),
    })
}
#[no_mangle]
pub fn vol_slice(axis: usize, layer: usize, mode: usize, gain: f32) -> *const u8 {
    with(|v| {
        v.slice(axis, layer, mode, gain);
        v.image.as_ptr().cast()
    })
}
#[no_mangle]
pub fn vol_camera() -> *mut f32 {
    with(|v| v.camera.as_mut_ptr())
}
#[no_mangle]
pub fn vol_render(axis: usize, mode: usize, gain: f32, opacity: f32, size: usize) -> *const u8 {
    with(|v| {
        v.render(axis, mode, gain, opacity, size);
        v.image.as_ptr().cast()
    })
}
