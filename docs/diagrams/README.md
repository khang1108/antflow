# Diagrams for `momo_shieldops_spec.md` (`v6.2`)

All 12 standalone SVGs embedded in `docs/momo_shieldops_spec.md` are authored with `/diagram-design` as self-contained HTML files in `src/*.html` (editorial light palette, offline system-font mode) and verified + exported via:

```bash
SKILL="../../.agents/skills/diagram-design"
DIAGRAMS=(
  exploration-vs-verification
  pipeline
  p4-signal-convergence
  fleet-knowledge-graph
  containment-states
  engagement
  rollout-states
  p4-worker-swimlane
  entities
  incident-states
  architecture
  soc-war-room-chat
)
for f in "${DIAGRAMS[@]}"; do
  python3 "$SKILL/scripts/self_check.py" --offline "src/$f.html"
  python3 "$SKILL/scripts/verify_geometry.py" "src/$f.html"
  python3 "$SKILL/scripts/export_svg.py" "src/$f.html" "$f.svg" --system-fonts
done
```

Preview any SVG as PNG with `rsvg-convert -w 1280 <name>.svg -o /tmp/<name>.png`.

P3 (Shield Gateway, human-approved containment, staging canary) detailed sequence diagrams remain as Mermaid sources in `p3-shield.md`.
