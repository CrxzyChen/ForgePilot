# Third-party notices

ForgePilot's original code is licensed under Apache-2.0 (see LICENSE).
Third-party code, generated upstream protocol bindings, dependencies and assets
retain their own licenses; the root license does not relicense them.

## OpenAI Codex 0.170.0

Studio distributes the pinned Codex CLI/App Server as a separate, unmodified
sidecar. The generated/codex-app-server directory contains protocol bindings
generated from that version; ForgePilot's connection layer is separate code.

- Upstream: https://github.com/openai/codex/tree/rust-v0.170.0
- License: third-party/codex/LICENSE (Apache-2.0)
- Upstream attribution: third-party/codex/NOTICE (preserved verbatim)
- Source license: https://raw.githubusercontent.com/openai/codex/rust-v0.170.0/LICENSE
- Source notice: https://raw.githubusercontent.com/openai/codex/rust-v0.170.0/NOTICE

The upstream NOTICE identifies Ratatui-derived MIT-licensed code. Its copyright
attribution remains in that NOTICE; the MIT terms are included alongside it.
Do not remove upstream attribution or license text when redistributing.
If modifying upstream code in future, prominently identify modified files.

The Studio packager includes these documents in resources/app and includes
Codex's LICENSE and NOTICE in resources/app/vendor/codex. Electron's existing
license files at the distribution root are not overwritten.

## Other dependencies

### AccessKit desktop adapters

ForgePilot vendors modified copies of `accesskit_windows` 0.35.2,
`accesskit_macos` 0.27.2 and `accesskit_atspi_common` 0.21.1. Each crate's
published source identifies the same [upstream revision](https://github.com/AccessKit/accesskit/tree/f3026222559c7f5f46d8f25cb7404de68eb149f0).
The adapter sources retain their original copyright headers. The `UPSTREAM.json`
and `LOCAL-PATCHES.json` files alongside each adapter identify the original
crate files and ForgePilot's edits.

[AccessKit's authors](third-party/accesskit-licenses/AUTHORS) license the
adapters under [Apache-2.0](third-party/accesskit-licenses/LICENSE-APACHE) or
[MIT](third-party/accesskit-licenses/LICENSE-MIT). Parts of all three adapters
derive from Chromium's accessibility implementation and also carry
[Chromium's BSD-style notice](third-party/accesskit-licenses/LICENSE.chromium).
The shared `third-party/accesskit-licenses` directory preserves the four
upstream files for all three adapters.

### Patched audio, graphics and physics crates

| Included crate | Source license |
| --- | --- |
| CPAL 0.16.0 | [Apache-2.0](third-party/cpal/LICENSE) |
| wgpu-hal 30.0.1 | [MIT](third-party/wgpu-hal/LICENSE.MIT) or [Apache-2.0](third-party/wgpu-hal/LICENSE.APACHE) |
| Rapier 2D and 3D 0.36.0 | Apache-2.0 for [rapier2d](third-party/rapier2d/LICENSE) and [rapier3d](third-party/rapier3d/LICENSE) |
| Parry 3D 0.31.1 | [Apache-2.0](third-party/parry3d/LICENSE) |

Each crate's vendored directory contains its upstream identity and a
`LOCAL-CHANGES.md` describing the local modifications.

### N12-04 project text

The CPU Text Server pins HarfRust 0.16.0 (MIT,
https://github.com/harfbuzz/harfrust) and unicode-bidi 0.3.18 (MIT OR Apache-2.0,
https://github.com/servo/unicode-bidi). Cargo.lock records the complete resolved
dependency graph. These libraries perform CPU shaping and bidirectional ordering;
they do not select system fonts or own GPU resources.

Fixed Noto Sans, Noto Sans Arabic and Noto Sans Hebrew test fonts are preserved in
`fixtures/engine/text`, each with its original OFL-1.1 license. `UPSTREAM.json`
records immutable Git blob identities, download locations, byte lengths and
SHA-256 hashes. They are acceptance assets, not implicit fallback fonts in Player.
Project authors explicitly supply their own font closure and redistribution rights.

### Native navigation dependencies

The development navigation core uses Rerecast 0.4.0 (MIT OR Apache-2.0)
and a locally modified recastnavigation-rs 0.1.0 binding (MPL-2.0).
The binding's bundled Recast/Detour C++ source retains its Zlib license.
Binding source and license: `third-party/recastnavigation-rs/LICENSE.txt`;
C++ notice: `third-party/recastnavigation-rs/recastnavigation/License.txt`.
`UPSTREAM.json` records provenance and original hashes; `LOCAL-CHANGES.md`
identifies the modified files. The Player depends on this binding through the
runtime and navigation crates. The covered source is included under
`third-party/recastnavigation-rs`. For an executable distribution, make the
corresponding covered source available to recipients under MPL-2.0 and tell
them how to obtain it.

### Noto Sans SC

The generic Player embeds the unmodified Noto Sans SC variable font, rasterized
with ab_glyph, for portable Chinese HUD text. Upstream: Google Fonts,
https://github.com/google/fonts/tree/main/ofl/notosanssc . Copyright and SIL
Open Font License 1.1 are preserved in `third-party/noto-sans-sc/OFL.txt`.
Standalone game packages include `NOTO-SANS-SC-OFL.txt`; the Player also exposes
the embedded license through `--font-license`.

The source font file SHA-256 is
`a3041811a78c361b1de50f953c805e0244951c21c5bd412f7232ef0d899af0da`.

### mikktspace 1.1.1

The normal-map tangent preparation adapter uses mikktspace-wasm by Don McCurdy,
an implementation of MikkTSpace in WebAssembly. Upstream:
https://github.com/donmccurdy/mikktspace-wasm . Package version is pinned in
package-lock.json. The package is MIT licensed; its LICENSE must accompany any
distribution that includes its JavaScript or WebAssembly. This dependency is
currently used by the headless preparation check, not yet bundled into the
Studio normal-map rendering path.

Copyright (c) 2021 Don McCurdy

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

### AI Game Sans SC 1.000

The UI2 font profile bundles `third-party/ai-game-sans-sc/AIGameSansSC.ttf`,
a renamed derivative of Noto Sans SC with the U+FFFD outline from Noto Sans
2.015. Both inputs use the SIL Open Font License 1.1. The original character
mapping, glyphs, metrics and variation axes are retained; the replacement
character and derivative family names are added. Source URLs, exact hashes
and modification details are recorded in that directory's `manifest.json`
and `README.md`. Preserve both `original-OFL.txt` and `donor-OFL.txt` when
redistributing the derivative. The original Noto Sans SC file remains available
for historical consumers; new UI2 deliveries require the pinned new profile.

### gltf-rs 1.4.1

The native Player's static GLB adapter uses the unmodified `gltf` crate with
automatic filesystem import disabled. Upstream: https://github.com/gltf-rs/gltf
License: MIT OR Apache-2.0; ForgePilot uses the Apache-2.0 option. The crate's
upstream license files and transitive dependency notices must be retained when
redistributing. Source metadata: https://docs.rs/crate/gltf/1.4.1/source/Cargo.toml

### Khronos glTF Validator 2.0.0-dev.3.10

The development-only `gltf-validator` npm package is used to independently
validate exported GLB test fixtures. It is not bundled into the Studio runtime.
Upstream: https://github.com/KhronosGroup/glTF-Validator
License: Apache-2.0, retained in the installed package. No upstream code is
modified or copied into ForgePilot source files.

This notice addresses the bundled Codex integration; it is not an exhaustive
license inventory of all transitive npm, Rust or Electron dependencies.
Preserve those components' license and attribution files when redistributing.
Generated media may also have provider-specific usage terms. This license does
not grant OpenAI trademarks, model weights, or access to paid model services.
