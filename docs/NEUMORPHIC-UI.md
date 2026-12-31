# CTF-arisksec v2.1 UI system

The React application uses a dark graphite/green-black neumorphic surface with soft raised cards, inset form controls, and light-green emphasis. The visual system is intentionally clean and readable; there is no decorative terminal, shell prompt, simulated CLI panel or terminal-style landing visual.

Key files:

- `web/src/theme.css` — design tokens, layout, shadows, responsive behavior, controls and page surfaces.
- `web/src/styles.css` — imported component stylesheet.
- `web/src/App.tsx` — React views for auth, overview, events, challenge arena, WASM lab, teams, rankings, Hall of Fame, certificates, account security and organizer studio.

Accessibility includes visible keyboard focus, semantic form labels, reduced-motion handling, color contrast review and mobile navigation. Complete a browser/device visual test after Amplify deployment.
