# Fluxlab · 3D antenna lab

This experimental branch adds a six-component electromagnetic solver and a 3D wire editor alongside the existing 2D sandbox. The public website still runs the stable 2D edition.

**[Build locally](#build-and-test)**, then open **dist/Fluxlab-3D.html** or visit [3D Lab on the local server](http://127.0.0.1:4174/Fluxlab-3D.html). Keep `index.html` and `Fluxlab-3D.html` together for the links between workspaces. Each page also runs independently.

[![Red and blue magnetic wavefronts around a driven Yagi in the 3D volume view](screenshots/volume-3d.jpg)](screenshots/volume-3d.jpg)

### Look through the wave

Choose **Volume** or [start in Volume on the local server](http://127.0.0.1:4174/Fluxlab-3D.html#volume). Pick **XY → Face plane** to look through every Z layer. Try pausing and dragging in **Orbit** to inspect one instant from different angles. Use **Slice** to isolate one plane again. Switching views leaves the simulation running or paused as you set it.

- Choose **Hz** on the Yagi to follow opposite signs of the magnetic field in blue and red. **Electric RMS** and **Magnetic RMS** show averaged strength.
- Reduce **Opacity** to see through strong fields. Increase **Sensitivity** to reveal weak ones. Opacity changes only the display. The wires and feed stay visible over the field.
- The layer slider always sets the drawing plane. Toggle the grid to see the plane inside the volume. Selecting **Wire** brings it back automatically.

| ![Field slice through the 3D Yagi with four passive rods](screenshots/antenna-3d.jpg) | ![Bent dipole with wires along all three axes and a vertical gap](screenshots/bent-3d.jpg) |
| --- | --- |
| **Yagi–Uda** · Move the slice away from the elements. Erase one director and watch the field after it settles. | **Bent dipole** · Orbit the two ends and switch between XY, XZ and YZ to see the field away from the wires. |

### Build a wire antenna

1. Choose **Blank**, **XY** and **Face plane**. In **Wire**, enter a centerline length in mm, choose λ/2 or λ/4, or drag freely. Drag along X or Y. The display shows the snapped length.
2. Switch to **XZ** or **YZ** to draw a Z segment. The new plane passes through the last endpoint. Use the slider or + and − for a different layer. Stay inside the dashed boundary.
3. Choose **Feed** and click between the ends of a wire. Each click adds a source with a one-cell gap across the full square cross-section. The wire orientation sets Ex, Ey or Ez. Leave at least one metal cell between gaps on a shared wire. Click a letter to jump to its layer. The arrow next to each feed moves it to the next wire location you click. The × removes it and restores the metal. Erase removes a whole segment and its feeds.
4. Select **3D** and **Orbit**. Right-drag or Alt-drag rotates from any tool, Shift-drag pans, and scrolling zooms. Click the percentage to recenter. The **Auto** display shows the normal H component, switching to magnetic RMS if the drive points through that plane.
5. Each of the 16 feeds A–P has an **Amp** slider (0× to 2×) and a **Phase** slider (0° to 360°). Arrow keys adjust by 0.01× or 1°. All feeds share one frequency. Frequency, amplitude and phase edits take effect on the next step without restarting the oscillator. Undo and redo also work on individual slider edits.
6. Edits to the geometry, mesh or backend restart the simulation. **Save** writes a `fluxlab-3d-2` JSON project with dimensions in mm, feed locations, amplitudes and phases. Original `fluxlab-3d-1` designs open with their single feed at 1× and 0°. The 2D projects use a separate format.

### Try a four-element array

Open [Phased array on the local server](http://127.0.0.1:4174/Fluxlab-3D.html#array) or choose **Phased array** in the preset menu. The four parallel dipoles start at 0°, 45°, 90° and 135°. Try setting the outer two amplitudes to 0.50× while leaving the inner pair at 1×. Reverse the phase order and compare the field in **Magnetic RMS**. Use **Slice** for local measurements.

![Four separately driven dipoles with live amplitude and phase sliders](screenshots/array-3d.jpg)

### 3D model and limits

The 768 mm air cube uses a [3D Yee grid](https://eecs.wsu.edu/~schneidj/ufdtd/chap9.pdf) with E on edges, H on faces, cΔt/Δ = 0.5 and 32-bit fields. Each outer eighth has graded damping. Expect some reflection from the boundary. RMS combines the three staggered samples of E or impedance-scaled H with exponential averaging over roughly 1.35 cycles.

Volume casts orthographic rays through the entire field. Each ray samples successive layers along the most face-on grid axis and interpolates the four neighboring samples in each layer. It blends colors from front to back until it leaves the cube or reaches 99.99% opacity. A sample of opacity α adds (1 − accumulated opacity) × α to the ray. Each sample's opacity depends on field strength, the opacity slider, cell pitch and viewing angle. Overlapping colors are a visual mixture. Use Slice for the sign of the field at a specific location.

Choose **Domain → Mesh** to change resolution. The cube stays 768 mm across. Each doubling of the grid side uses eight times as many cells and twice as many steps per simulated nanosecond. Start at 96³ and switch to a finer mesh to inspect small gaps or thin elements.

| Grid | Cells | Cell pitch | Field and material buffers |
| --- | ---: | ---: | ---: |
| 64³ | 262,144 | 12 mm | 10 MiB |
| 96³ (default) | 884,736 | 8 mm | 33.75 MiB |
| 128³ | 2,097,152 | 6 mm | 80 MiB |
| 256³ | 16,777,216 | 3 mm | 640 MiB |
| 512³ | 134,217,728 | 1.5 mm | 5 GiB |

The table counts two four-float fields and an eight-byte material record per cell. At 512³ WebGPU needs 1 GiB storage buffer bindings, 5 GiB of GPU memory and an additional 1 GiB of system memory for the material copy, plus working space. The CPU fallback splits 512³ into four sections that exchange boundary planes at each half-step. It needs about 6 GiB of RAM and may take seconds per step.

[![Yagi antenna on the 512³ mesh with 1.5 mm cells](screenshots/mesh-512.jpg)](screenshots/mesh-512.jpg)

Only the finished RGBA image returns to the editor. Slice uses one pixel per mesh cell. The volume projection uses 384 × 384 pixels on WebGPU and 160 × 160 or 192 × 192 on WASM. Changing the projection resolution leaves the simulation mesh intact.

Rods are square perfect conductors aligned with X, Y or Z. Pinning all twelve electric edges of each metal voxel enforces zero tangential E. Each gap imposes a field along the positive wire axis proportional to Aᵢ sin(θ + φᵢ). At 0× the source holds that axial field at zero. Waves already in flight continue to propagate. A wire's displayed length is the distance between the first and last voxel centers. Its full metal envelope extends half a cell past each endpoint. Widths snap to the nearest odd number of cells. Check the hover readout after changing meshes. Each remesh uses the stored physical dimensions.

Compare relative fields and symmetry across several meshes. The smallest square wire is 1.5 mm across at 512³. Modeling a thin round wire would require a different geometry model or a [thin-wire formulation](https://research-repository.griffith.edu.au/server/api/core/bitstreams/b5f430cb-7723-5ef2-92e6-feb648632ba9/content#page=65). The prototype omits finite conductivity, cable effects, source impedance, matching, calibrated gain and a near-to-far-field transform. Use a validated antenna solver and measurements to evaluate a real build.

**Implementation** · `core/volume.rs` and `core/volume_wasm.rs` implement the Rust reference solver, materials and drive. `web/volume/` contains the editor, worker, WebGPU dispatch and shaders.

- `npm run test:mesh3d` checks fine mesh dimensions, project loading and equality between split and single-domain CPU fields. Add `-- --large` to run four CPU steps and render a slice at both 256³ and 512³. Allow at least 6 GiB of free RAM for the large tests.
- `npm run test:feeds3d` checks multiple feeds and compares CPU and WebGPU at 64³. `npm test` includes 3D checks for geometry, axial symmetry, field propagation, passive elements, stability, ray alignment and transparency.
- `npm run bench:3d` compares both solvers on the 64³, 96³ and 128³ grids and checks the rendered slice and volume with Dawn. The throughput test runs 12 steps per batch with one slice render on the GPU. Use the browser counters to measure interactive volume performance.

## 2D electromagnetic wave sandbox

**[Open Fluxlab in your browser](https://www.fluxlab-app.com/)** · [Build locally](#build-and-test) · [Physics and limitations](#simulation-model)

Draw an antenna, drive it with a signal and watch the field change as you move a feed or adjust its phase. Fluxlab solves Maxwell’s equations on a two-dimensional grid. The simulation runs locally in your browser using WebGPU or a Rust and WebAssembly SIMD fallback.

[![Three signal feeds produce overlapping blue and red wavefronts. The three markers on the oscillator control their phase offsets.](screenshots/interference.jpg)](https://www.fluxlab-app.com/)

## Try an experiment

Open **Presets** to explore [14 editable experiments](web/presets.json). You can draw and tune the feeds while the simulation runs.

| [![Yagi antenna with a directional lobe and approximate polar plot](screenshots/yagi.jpg)](screenshots/yagi.jpg) | [![Five phased emitters in the field strength view](screenshots/phased-array.jpg)](screenshots/phased-array.jpg) | [![Wavefronts spreading through two slits in a conducting wall](screenshots/double-slit.jpg)](screenshots/double-slit.jpg) |
| --- | --- | --- |
| **Yagi–Uda antenna** · Select Radiation and erase a passive director to see how the pattern changes. | **Linear phased array** · Select Strength and reverse the phase order of the five feeds to steer the beam. | **Double-slit diffraction** · Close one opening with Conductor and watch the interference pattern change. |

For a waveguide experiment, download [the 90° bend](examples/Waveguide-bend.json) and [the same bend with a slot](examples/Waveguide-bend-slot.json). Choose **File → Open JSON** to compare them. The [parallel plates](examples/Waveguide-cutoff.json) and [folded dipole](examples/Folded-dipole.json) are editable too. **File → Save JSON** saves the geometry, guides, material properties, feeds and probes. Reopening a project starts the fields from rest.

**Help & physics** (`?`) shows the equations and current grid dimensions. This is a 2D model with perfect conductors. Use its plots to compare designs. They cannot predict calibrated 3D antenna gain or feed impedance.

## First experiments

- Open **Two-emitter interference**, then click B in the feed list and set it to 180°. Switch to **Strength**. The center line becomes a null as the earlier waves leave.
- Pick **Yagi–Uda antenna** and open **Radiation**. Only one element has a feed. Erase the reflector or a director and watch the measured power change.
- Open **Linear phased array**. Change the five phases from 0°, 45°, 90°, 135°, 180° to 180°, 135°, 90°, 45°, 0°. The two main beams tilt the other way.
- For a new antenna, choose **File → New project**, then select Conductor, the line tool and a 1 px brush. At 512² and 0.937 GHz, draw a vertical line roughly 29 cells long. Put a feed in the center and choose Vertical in its row. A directional feed temporarily cuts a narrow gap through the wire. Moving it restores the painted metal.
- Select Probe and click the grid. Click a probe to inspect it, or drag it to move it. The panel shows the selected field component. **FFT** toggles a one-sided spectrum. Click the color strip for sensitivity or the linear/logarithmic strength scale.

Drag markers vertically on the oscillator to set phase. Each row has an amplitude slider and a clickable letter with precise settings. Frequency changes preserve oscillator phase. Use the wheel or zoom controls to magnify the field, the hand tool or middle mouse to pan and the fit button to show the full square including the absorbing layer. The initial view fills the canvas and crops the edges. Rectangles and circles are outlines. Use fill inside a closed shape to make a solid object.

Space toggles playback. Period advances one step. R resets the fields, G toggles the grid and ? opens help. B, L, U, C, F, E and H select brush, line, rectangle, circle, fill, eraser and pan. Right-drag erases. Ctrl/Cmd+Z undoes edits. Add Shift to redo. Ctrl/Cmd+S exports JSON. Save includes the resolution, material strokes and properties, oscillator, feeds and probes. Live fields, probe history, view and undo history are transient. Loading a project or changing resolution restarts the fields. A project supports 16 sources and eight probes.

## Drawing antennas to scale

Open **Folded dipole** for an example with three construction guides. Zoom in and try **Wires → RMS current** and **Dim surrounding field** to inspect the return path. The default live colors use green for rightward or downward current and amber for leftward or upward current. Plain metal restores the silver display.

1. Choose **Snap** (S) and set a grid spacing beside it. The grid is centered on the domain. At low zoom only a subset of grid lines are visible. G controls grid visibility separately.
2. Choose **Guide** (D). Drag to lay out a boom and a perpendicular driven element. Shift constrains angles to multiples of 45°. Select a guide on the canvas or by number. Enter an offset such as `40 mm`, `λ/4` or `lambda * 0.2` and press + or − to make a parallel copy. The new guide is selected for repeated spacing. The eye hides all guides and suspends guide snapping. Delete removes the selected guide. These actions leave physical geometry alone.
3. Select **Conductor** and **Line** (L). Choose a 1 px brush for a thin wire. Set **Length** to `λ/2` and check **Center**. Start at a guide intersection and drag in the desired direction, or select a fixed orientation and click. Clear Length for free drawing. Snap targets include guide ends, midpoints and crossings. Hold Alt to bypass snaps. Use undo or the eraser for painted wires.
4. For a folded element, place two parallel half-wave legs, then clear Length and uncheck Center. Connect the ends with short lines. Put a feed in the middle of one leg. Choose Ex for horizontal legs or Ey for vertical legs. A mismatched axis opens only a single pixel and displays a hint.

Bare distances are millimeters. The entry fields support mm, cm, m, in, cells, divisions and multipliers of the free-space wavelength `299.792458 / frequency_GHz` in mm. The grid pitch rounds to whole cells. Parallel guides preserve fractional spacing. Painted centerline endpoints round to cells, so check the actual length in the drag readout. At 512² each cell is 5 mm. Changing frequency affects future wavelength calculations while placed guides and wires stay put. Projects store up to 128 guides, along with the static strokes. The grid snap preference is local to the editing session.

## Build and test

Use Node.js 22 or newer and stable Rust with rustup. Run these commands from the repository root. On Windows use `npm.cmd` if script execution is disabled.

```sh
rustup target add wasm32-unknown-unknown
npm ci
npm run build
npm run dev
```

Open [the local server](http://127.0.0.1:4174/). For offline use, open the generated **dist/Fluxlab.html** in a current desktop browser. It embeds the solver, shaders, worker, fonts and interface.

The browser needs WebAssembly SIMD, dedicated workers and OffscreenCanvas. Auto prefers WebGPU. Choose CPU in Settings to force the fallback.

After the build, run `npm test` for the feed controls, drafting and solver tests. Run `npm run bench` separately for CPU and GPU comparisons and throughput measurements.

`npm run build` builds the Rust release target, checks TypeScript and creates both distributions. `npm run build:web` reuses the current compiled solver. `cargo check --lib` checks the native library. The optional `webgpu` npm package supplies Dawn for Node benchmarks only. Benchmarking requires a supported adapter. The browser build has no dependency on that package.

## Simulation model

The TEz Yee lattice spans 2.56 m on each side. The model uses normalized electric field values and impedance-scaled Hz. Amplitudes are relative. With cell length Δ = 2.56/N, the time step is 0.65 Δ/c, below the square-grid Courant limit. Ex and Ey use forward differences of Hz. The next Hz uses the backward difference curl of the new electric field. Space and time are staggered. The displayed components and probes retain their staggered samples.

- Air has relative permittivity and permeability of one. Dielectric parameters use εᵣ, μᵣ and electrical conductivity in S/m. The interface bounds εᵣμᵣ at four and frequency at 1.8 GHz to maintain at least eight samples per wavelength at 256².
- Metal is a stair-stepped perfect electric conductor. Electric fields are forced to zero in the conductor. The wire overlay uses the two magnetic-field differences suppressed by this constraint, proportional to the surface response. In screen coordinates these are `Jx ∝ H[j+n] − H[j]` and `Jy ∝ H[j] − H[j+1]`. Live color follows the component with greater magnitude at each cell, so a bend can change color. RMS uses an exponential average of the sum of their squares with a 1.35-cycle time constant. These are relative 2D estimates. No calibrated amperes, DC circuit solver or feed-impedance model is included.
- Point sources add to Hz. Axis-aligned gap feeds impose Ex or Ey. Sources share a continuous master phase, with a one-cycle startup ramp. Their per-step values are generated in Rust. The GPU receives compact drive parameters and cell tags. Antenna directivity emerges from the solver.
- The outside twelfth of each edge uses graded electric and magnetic damping. This sponge can reflect at grazing incidence. The painted absorber uses stronger matched losses.
- Strength is exponentially averaged mean square with a 1.35-cycle time constant, displayed as RMS. The logarithmic control compresses amplitudes for display. Phase uses sine/cosine synchronous detection, with low-amplitude samples masked. Changing component or view starts a fresh averaging window. Let the simulation run for several periods after changes.
- Radiation is the normalized mean square of the selected component at 360 points on a circle centered on the feeds. Zero degrees points right, 90° up. The estimate includes near fields and reflections. Keep antennas inside the dashed ring. These are relative **2D** measurements. They do not predict calibrated power, dBi, three-dimensional antenna gain or a far-field transformation.
- Probes record the last 512 steps. The CPU performs a windowed radix-2 FFT with three-bin peak interpolation, estimates RMS and demodulates phase against the master. Short traces, startup transients and closely spaced tones limit precision.

## Code map

| Module | Responsibility |
|---|---|
| `core/lib.rs`, `core/wasm.rs` | Portable world state and thin instance-local WASM interface |
| `core/solver.rs` | Structure-of-arrays reference update with four-wide WebAssembly SIMD and scalar native path |
| `core/material.rs` | Rasterization, fill, cell tags, coefficients and damping |
| `core/oscillator.rs` | Clock, source phases and drive batches |
| `core/measurement.rs`, `core/render.rs` | FFT, probe readouts, palette and CPU mapping |
| `web/field.wgsl`, `web/display.wgsl` | Separate GPU E/H passes, sampling and direct field rendering |
| `web/gpu.ts`, `web/cpu.ts`, `web/worker.ts` | Shared backend contract, buffer lifecycle, pacing and counters |
| `web/editor.ts`, `web/oscillator.ts`, `web/analysis.ts` | Gestures, live tuning and plots |
| `web/drafting.ts`, `web/draft-ui.ts` | Dimensions, snapping, guide geometry and drawing controls |
| `web/project.ts`, `web/app.ts` | Versioned JSON validation, experiments, history and browser controls |

## Validation and observed performance

The tests in `tests/physics.mjs` run against the release SIMD binary. They check propagation delay, absorption, frequency continuity, PEC shielding and reflection after a live edit, interference, drawing and gap restoration, passive directivity, array steering, reusable JSON, probe measurements, finite fields in all presets and field reset. In a 256² test switching from in-phase to opposite-phase excitation reduced center-line power to 0.00132 of its original value. Forward/back sector power ratios were 1.01 for a dipole and 10.12 for the Yagi. Reversing a 60° progressive phase offset moved the strongest right-facing array lobe between −24° and +24°.

`tests/compare.mjs` runs the same mixed-material scene with all three source types on WebGPU and SIMD. It compares Ex, Ey, Hz, wire power and probe traces after each 128-step block and checks ring samples. Maximum absolute component discrepancy over the four checkpoints was 1.23 × 10⁻⁷, below the 10⁻⁴ test tolerance. The wire colors matched on all 778 conductor cells in each of the three displays. Throughput runs in a separate process to isolate the native adapter from texture readback. Only tests read back whole GPU fields. During interaction the GPU renders directly and returns only requested measurements.

One Windows run using Node 24 and Dawn D3D12 driver 32.0.16.1088 measured the following throughput in steps/s. CPU timings isolate stepping. GPU batches include one offscreen render and completion wait per 16 steps. The different timing scopes limit direct comparisons.

| Grid | SIMD | GPU 8×8 | GPU 16×16 | GPU 32×8 |
|---|---:|---:|---:|---:|
| 256² | 12,803 | 25,097 | 25,693 | 25,227 |
| 512² | 1,329 | 18,836 | 21,647 | 19,708 |
| 1024² | 225 | 7,181 | 7,633 | 8,044 |
| 2048² | 57 | 2,245 | 2,523 | 2,490 |

The default 512² grid and 16×16 groups balance detail, CPU fallback speed and consistency across sizes. At normal speed the worker targets 150 steps/s at 512², scaling steps with resolution to keep physical time consistent. It adjusts batch size to the device budget and targets 60 field frames/s. In-browser counters reported about 60 frames/s and 150 steps/s on both backends at 512² with the folded dipole. FPS counts completed field renders. Physical screen refreshes can differ. Performance varies with grid, view, browser, hardware, operating conditions and background throttling.

Inter and IBM Plex Mono are bundled under their respective Open Font Licenses. Lucide icons are bundled with license notices. See `dist/*-license.txt` or the notices embedded in the standalone HTML.
