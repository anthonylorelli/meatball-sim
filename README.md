# Meatball Sandwich Bite Physics Simulation

An interactive 3D browser physics simulation of biting into an Italian meatball sub, built with **Three.js** and **Vite**, visualizing the coupled biomechanics and fluid-structure forces behind the classic meatball blowout.

## Physics & Force Visualization

The simulation runs a coupled 120 Hz solver (`src/physics/SandwichPhysics.js`) and renders color-coded 3D force vectors, a wedge-angle protractor ($\theta$), an internal squeeze-film pressure heatmap, and a live force-vs-time oscilloscope:

- **Bite Force ($F_{\text{bite}}$)** — Upper and lower dental arches closing onto the hoagie roll, indenting the crust and inducing localized shear.
- **Deformable Hoagie Roll** — 17-node viscoelastic Euler-Bernoulli beams for the top and bottom bun halves that flex into a wedge angle $\theta$ according to crust stiffness ($EI$).
- **Normal Reaction ($F_N$) & Wedge Squeeze-Out ($F_{\text{squeeze}} = F_N \sin\theta$)** — Tilted bun normals generate axial thrust pushing the 4 squishable meatballs toward the rear exit.
- **Interface Friction ($F_f$)** — Coulomb static-to-kinetic stick-slip friction modulated by marinara lubrication ($\mu_s$ from `0.68` dry to `0.055` heavy marinara).
- **Marinara Squeeze-Film Pressure ($F_{\text{sauce}}$)** — Cavity compression creates hydrostatic pressure $P(x)$ that accelerates meatballs and 280 sauce droplets out the ends and sides.
- **Melted Mozzarella Adhesion ($F_{\text{cheese}}$)** — 43 Kelvin-Voigt viscoelastic cheese tethers that resist slip, thin as they stretch, and snap past yield elongation.
- **Rear Pinch Grip ($F_{\text{grip}}$)** — Optional counter-wedge grip at the rear of the roll that contains the meatballs during a bite.

Ejection occurs when driving thrust overcomes resisting forces:

$$F_N \sin(\theta) + F_{\text{sauce}} > \mu_s F_N + F_{\text{cheese}} + F_{\text{grip}}$$

## Interactive Controls

- **Presets**: *Classic Blowout*, *Pro Pinch Grip*, *Mozzarella Lock*, and *Direct Chomp*
- **Camera Views**: *3/4 Studio*, *Side Cutaway*, *Rear Exit*, *Top-Down*, plus full orbit/zoom and **X-Ray FBD** mode
- **Parameters**: Max Bite Force, Marinara Lubrication, Crust Stiffness ($EI$), Melted Cheese Pull, Bite Position, Rear Pinch Grip, Manual Bite Scrub, and slow-motion playback (`0.15×`–`1.0×`)
- **Shortcuts**: `B` to bite, `Space` to pause/resume, `R` to reset, `C` for side cutaway, `X` for X-Ray FBD

## Running Locally

```bash
npm install
npm run dev
```

To create a production build:

```bash
npm run build
npm run preview
```

## Deployment (GitHub Pages CD)

Pushes to `main` automatically build and deploy the production bundle to GitHub Pages via `.github/workflows/deploy-pages.yml`:

- **Live URL**: https://anthonylorelli.github.io/meatball-sim/

