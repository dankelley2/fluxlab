import { cellMM, compact, wavelength } from './drafting'
import type { Scene } from './types'
import { dialog, modal } from './ui'

const quickGuide = `<p>This is a 2D TE simulation of a 2.56 m square. Antenna behavior is approximate. Real 3D radiation and gain can differ.</p>
<h3>Make a wave</h3><p>Pick <b>Feed</b> and click the grid. Move its letter to reposition it. Drag the matching marker up or down on the oscillator for phase. Each feed row controls amplitude.</p>
<h3>Draw a measured antenna</h3>
<p>Turn on <b>Snap</b> (S) and set the grid spacing beside it. Choose <b>Guide</b> (D) and drag a vertical line. Enter an offset such as <b>40 mm</b> or <b>lambda * 0.2</b>. Use + or − for a parallel copy. Click a guide to select it. The eye hides guides and disables guide snapping.</p>
<p>Choose <b>Conductor</b> and <b>Line</b> (L). For a dipole, set a 1 px brush, choose <b>λ/2</b> and check <b>Center</b>. Drag from a guide intersection along the element. Clear Length to draw freely. Shift locks 45° steps. Alt bypasses snapping.</p>
<p>Lengths use the master frequency’s free-space wavelength. A bare number means millimeters. Try cm, m, in, cells or λ/4. Dragging shows the actual centerline length rounded to simulation cells. Tuning preserves placed guides and metal. Undo or erase to redraw a wire.</p>
<h3>Drive an antenna</h3><p>Drop a feed on the wire and click its letter in the feed list. Choose <b>Horizontal · Ex</b> for a horizontal wire or <b>Vertical · Ey</b> for a vertical one. This opens a slot one grid cell wide across the wire. A Point feed excites Hz in a single cell.</p>
<h3>Follow the current</h3><p>Open <b>Folded dipole</b> and slow playback. In <b>Wires</b>, live color shows the stronger local surface-current component. Green means right or down, amber means left or up. RMS shows relative strength over time. This 2D estimate uses the magnetic field at the metal surface and has no calibrated ampere scale.</p>
<h3>See the field</h3><p>Blue is positive and pink is negative. Click the color bar for sensitivity or strength scale. Choose <b>Probe</b> to measure a cell. Radiation compares the mean square of the selected field around a ring.</p>
<h3>Shortcuts</h3><p>Space pauses, period advances one step, R clears the fields. Scroll to zoom. Use H or the middle button to pan. Right-drag to erase. G toggles the grid.</p>
<small>File saves geometry, guides, material settings, probes and feeds as JSON. Field history starts fresh when opened.</small>`

function assumptions(s: Scene) {
  return `<h3>What does a drawing represent?</h3>
<ul>
<li><b>A cross-section through a 2.56 m square.</b> Each cell spans ${compact(cellMM(s.n))} mm. Imagine pulling your entire drawing, including the feeds, infinitely far out of both sides of the screen. A drawn wire behaves like a strip extending through that depth. There are no front or back ends.</li>
<li><b>One polarization (TE<sub>z</sub>).</b> The electric field points along x or y. The magnetic field points through the screen. Nothing varies with depth. Waves can reflect, diffract, refract and interfere in the plane.</li>
<li><b>A bend can reflect energy.</b> Two solid walls form a parallel-plate guide. A bend can send a wave back toward the feed. For leakage, erase a short slot through one wall. Real seams, finite wall conductivity and modes of a 3D hollow tube are outside this model.</li>
</ul>
<h3>What do the materials do?</h3>
<ul>
<li><b>Air</b> uses free-space wave speed, relative permittivity and permeability of 1, and zero conductivity.</li>
<li><b>Conductor</b> is a perfect electric conductor (PEC). It forces the electric field to zero in metal cells. Fields induce surface current, with no skin depth, resistive loss or heating. An intact wall blocks transmission.</li>
<li><b>Dielectric</b> uses one set of properties for every painted region. Your settings are εᵣ = ${s.eps}, μᵣ = ${s.mu} and σ = ${s.sigma} S/m. They are linear, isotropic and constant with frequency. Conductivity adds electric loss.</li>
<li><b>Absorber</b> damps both fields artificially. The outer twelfth of the grid on each side also damps waves progressively. Small reflections can return. Keep measurements away from these edges.</li>
</ul>
<h3>How should I read the results?</h3>
<ul>
<li><b>Feeds</b> share a frequency. Ex and Ey impose an electric field at the center of a one-cell slot in an aligned wire. At a junction, on a very thick wall or across the wrong axis, the cut can be limited to one cell. Point adds a magnetic excitation at one cell.</li>
<li><b>Wires and Radiation</b> show relative current and angular field strength. Use them to compare designs, steer beams and find nulls. The model does not give calibrated amperes, watts, 3D gain, feed impedance, SWR or S-parameters.</li>
<li><b>Check resolution.</b> Diagonals and curves form steps on the grid. Repeat a design on a finer grid to check whether a gap, beam or resonance shifts. Give transients time to settle before comparing probes.</li>
</ul>`
}

function equations(s: Scene) {
  const dx = cellMM(s.n)
  const dt = (0.65 * dx) / 0.299792458
  const lambda = wavelength(s.freq)
  const index = Math.sqrt(s.eps * s.mu)
  return `<h3>This project</h3>
<div class="formula">${s.n} × ${s.n} cells · f = ${compact(s.freq * 1000)} MHz<br>
Δ = ${compact(dx)} mm · Δt = ${compact(dt)} ps<br>
λ₀ = ${compact(lambda)} mm ≈ ${(lambda / dx).toFixed(1)} cells<br>
λ in lossless dielectric ≈ ${(lambda / index / dx).toFixed(1)} cells</div>
<p>Δ is the cell pitch in both directions. Guides use the free-space wavelength λ₀ = c/f. For a lossless dielectric, λ = λ₀/√(εᵣ μᵣ). The estimate above sets conductivity to zero.</p>
<h3>Maxwell’s equations in 2D</h3>
<p>Away from the feeds, metal and absorbing regions, the solver follows these curl equations with ∂/∂z = 0.</p>
<div class="formula">ε ∂Eₓ/∂t = ∂H<sub>z</sub>/∂y − σ Eₓ<br>
ε ∂Eᵧ/∂t = −∂H<sub>z</sub>/∂x − σ Eᵧ<br>
μ ∂H<sub>z</sub>/∂t = ∂Eₓ/∂y − ∂Eᵧ/∂x</div>
<p>ε = ε₀ εᵣ sets permittivity, μ = μ₀ μᵣ sets permeability, and σ is conductivity. Internally the solver scales H by the free-space impedance Z₀ ≈ 377 Ω.</p>
<h3>Time stepping</h3>
<div class="formula">Δ = 2.56 m / N<br>c Δt / Δ = 0.65 &lt; 1/√2</div>
<p>The finite-difference time-domain (FDTD) method uses a staggered Yee grid. Electric and magnetic samples alternate half a time step apart. Both backends use 32-bit fields and the same 2D Courant limit. Playback speed changes how quickly steps run.</p>
<h3>Coherent excitation</h3>
<div class="formula">θ ← θ + 2π f Δt<br>Sᵢ = Aᵢ sin(θ + φᵢ)</div>
<p>The master phase θ stays continuous when you retune. Each feed adds its own phase offset φᵢ and amplitude Aᵢ. The drive ramps up over the first cycle and scales by N/256 for grid resolution.</p>
<h3>Strength, phase and probes</h3>
<div class="formula">α = 1 − exp(−f Δt / 1.35)<br>M ← M + α (F² − M)<br>RMS = √M<br>φ = atan2(⟨F cos θ⟩, ⟨F sin θ⟩)</div>
<p>F is the selected component. Strength averages its square over time. Phase uses the same exponential averaging and fades near nulls. Probes use up to 512 samples, favoring whole cycles for RMS and phase. The spectrum uses a 512-point Hann-windowed FFT.</p>
<h3>Current and radiation</h3>
<div class="formula">Kₓ ∝ H<sub>z</sub>(x, y + Δ) − H<sub>z</sub>(x, y)<br>Kᵧ ∝ H<sub>z</sub>(x, y) − H<sub>z</sub>(x + Δ, y)</div>
<p>These magnetic-field differences estimate sheet current on the metal. Live color follows the stronger signed component. RMS combines both. Radiation samples M at 360 angles on a finite ring. It includes near fields and reflections and does not integrate outward Poynting flux or transform to the far field.</p>
<h3>Why can a narrow guide carry a wave?</h3>
<div class="formula">f<sub>c,m</sub> = m c / (2d) · m = 1, 2, …</div>
<p>Two parallel perfect plates with air spacing d support a TEM wave with no cutoff. For d = 150 mm, the first higher mode starts near 1 GHz. Below that, the TEM wave can still travel along the plates.</p>
<p>Further reading · <a href="https://eecs.wsu.edu/~schneidj/ufdtd/chap8.pdf" target="_blank" rel="noopener noreferrer">Schneider on 2D FDTD</a> · <a href="https://eng.libretexts.org/Bookshelves/Electrical_Engineering/Electronics/Microwave_and_RF_Design_II_-_Transmission_Lines_%28Steer%29/06%3A_Waveguides/6.03%3A_Parallel-Plate_Waveguide" target="_blank" rel="noopener noreferrer">Steer on parallel plates</a></p>`
}

export function showHelp(scene: Scene) {
  const pages = [quickGuide, assumptions(scene), equations(scene)]
  const titles = ['Quick guide', 'Assumptions', 'Equations']
  dialog(
    'Explore Fluxlab',
    `<div id="helpTopics" role="group" aria-label="Help topics">
    ${titles.map((title) => `<button type="button" aria-controls="helpContent">${title}</button>`).join('')}
    </div><div id="helpContent" role="region" tabindex="0"></div>`,
  )
  const content = modal.querySelector<HTMLElement>('#helpContent')!
  const buttons = modal.querySelectorAll<HTMLButtonElement>('#helpTopics button')
  function select(index: number) {
    buttons.forEach((button, i) => {
      button.classList.toggle('selected', i === index)
      button.setAttribute('aria-pressed', String(i === index))
    })
    content.setAttribute('aria-label', titles[index])
    content.innerHTML = pages[index]
    content.scrollTop = 0
  }
  buttons.forEach((button, i) => (button.onclick = () => select(i)))
  select(0)
}
