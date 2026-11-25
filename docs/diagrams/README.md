# Diagrams for `momo_shieldops_spec.md`

The SVGs for spec v6.1 (`pipeline.svg`, `engagement.svg`, `entities.svg`, `incident-states.svg`, `containment-states.svg`, `rollout-states.svg`) are authored with `/diagram-design` as self-contained HTML files in `src/*.html` and exported via `export_svg.py --system-fonts`:

```bash
SKILL="../../.agents/skills/diagram-design"
for f in pipeline engagement entities incident-states containment-states rollout-states; do
  python3 "$SKILL/scripts/self_check.py" --offline "src/$f.html"
  python3 "$SKILL/scripts/verify_geometry.py" "src/$f.html"
  python3 "$SKILL/scripts/export_svg.py" "src/$f.html" "$f.svg" --system-fonts
done
```

Section 6.1 (`architecture.svg`) is still generated via:

```bash
python3 src/architecture.py > architecture.svg   # hand-placed layout
```

Preview any SVG with `rsvg-convert -w 1280 X.svg -o /tmp/X.png`.

P3 (Shield Gateway, human-approved containment, staging canary) diagrams are Mermaid sources in `p3-shield.md`; GitHub renders them inline, so there is no SVG export step.
