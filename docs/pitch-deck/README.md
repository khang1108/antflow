# AntFlow `v6.3` — Finals Pitch Deck (10-Page PDF Edition)

10-page full-bleed 16:9 presentation deck built for the **MoMo Techday Challenge Finals** (*Imagine the Future Workspace: Human-Centered · AI-Powered*).

## Files
- [`AntFlow-v6.3-Pitch-Deck.pdf`](./AntFlow-v6.3-Pitch-Deck.pdf) — **Submission-ready 10-page full-bleed 16:9 PDF** (`1600 × 900`, exact 10 pages verified).
- [`AntFlow-v6.3-Pitch-Deck.pptx`](./AntFlow-v6.3-Pitch-Deck.pptx) — **Native editable 10-slide 16:9 PowerPoint (`.pptx`)** with embedded Vietnamese Speaker Notes on every slide.
- [`index.html`](./index.html) — Standalone 10-slide interactive Web Pitch Deck ([`deck.css`](./deck.css), [`deck.js`](./deck.js)).
- [`AntFlow-Tutorial-BGK.pdf`](./AntFlow-Tutorial-BGK.pdf) — One-page A4 Vietnamese quick-start for the judges (LaTeX source: [`tutorial-bgk/tutorial-bgk.tex`](./tutorial-bgk/tutorial-bgk.tex); fill in the demo account before printing).
- [`SPEAKER_NOTES_VI.md`](./SPEAKER_NOTES_VI.md) — Full Vietnamese finals script (~7 minutes + live demo), also embedded inside the Web Deck (`N` key).

## Presenter Shortcuts
| Key | Action |
| :--- | :--- |
| `→` / `Space` / `PageDown` | Next slide |
| `←` / `Backspace` / `PageUp` | Previous slide |
| `N` | Toggle Vietnamese Speaker Notes drawer |
| `G` | Toggle 10-slide Overview Grid |
| `F` | Fullscreen presentation mode |
| `P` | Open Print / 16:9 PDF export dialog |
| `Home` / `End` | Jump to Slide 01 / Slide 10 |

## Quick Local Launch
```bash
python3 -m http.server 4180 --directory docs/pitch-deck
# Open http://127.0.0.1:4180/
```

## Rebuild the judges' tutorial
```bash
cd docs/pitch-deck/tutorial-bgk
latexmk        # -> ../AntFlow-Tutorial-BGK.pdf (latexmk -pvc: rebuild on save)
```
Needs XeLaTeX plus the Noto Sans and JetBrains Mono fonts. Each step is one `\buoc[focal]{số}{tiêu đề}{mô tả}{bạn sẽ thấy}` call; UI paths use `\ui{...}`, button names `\nut{...}`.
