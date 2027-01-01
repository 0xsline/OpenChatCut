# Distribution checklist

Use clean build output. Do not reuse a desktop bundle from an earlier release.
For a packaged editor, look in Settings → Licenses and credits or the application's
`resources/dist/legal` directory. The font texts are under `resources/dist/fonts`.

## Before shipping

- Match the package to a source revision. Keep the complete corresponding source,
  build scripts and license materials available alongside that release. For a
  modified network service, provide the users of that deployment with the
  corresponding source for the deployed revision.
- The adapted ChatCut Agent Plugin workflows retain the historical GPL-3.0-only
  notice. [The record](src/agent/skills/NOTICE.md) lists the 15 directories,
  changes and dates. The Vite build writes their readable sources to
  `legal/agent-skills.txt`. Update the list when moving or adding adaptations.
  A later change in upstream licensing does not establish the original import's
  precise revision.
- Confirm your organization's Remotion eligibility for the installed version.
  [The full license](assets/legal/Remotion-License.md) covers individuals,
  for-profit organizations with up to three employees, nonprofit organizations
  and noncommercial evaluation under the Free License. Otherwise obtain a
  [Company License](https://www.remotion.pro/license). Check the specific
  restrictions on selling or licensing derivatives before redistribution.
  No team size, contract or authorization is inferred by the build.
- Keep the GitHub Copilot CLI unmodified and retain [its terms](assets/legal/Copilot-CLI-License.md).
  Review the exact production dependencies for each operating system, including
  third-party notices, bundled models and independently downloaded binaries.
- The [font manifest](assets/fonts/display-sources.json) pins the TTF inputs,
  WOFF2 outputs and OFL texts. The [compatibility table](assets/fonts/LICENSES.md)
  lists the families used when the original fonts are unavailable. Review old
  titles and line breaks before export. Voice widgets retain 35 historical IDs.
  Auditioning uses the provider selected by the ID after confirmation and may
  consume the user's quota. No historical sample recordings are bundled.

## Desktop FFmpeg

The npm wrapper license does not establish the permissions of the installed
FFmpeg executable. Inspect each target's actual `ffmpeg -version`, `ffmpeg -L`
and `ffprobe -L` output, including the renderer binaries. Keep their exact
source revisions, build configurations, patches and applicable notices. Supply
the corresponding source required for each build. The generic license texts
alone cannot satisfy these obligations.

Electron Builder checks the primary FFmpeg in the staged application before
signing. A build reporting nonfree components, an unrecognized license or a
failed probe stops packaging. See the
[upstream nonfree rule](https://github.com/FFmpeg/FFmpeg/blob/master/LICENSE.md#incompatible-libraries).
Use a native runner for each target. To substitute a trusted, reviewed,
self-contained executable built for that target, set
`OPENCHATCUT_DIST_FFMPEG` to its absolute path for the packaging command.
The hook checks basic export capabilities and replaces only the staged copy.
Runtime settings, the local npm installation and development exports are unchanged.
The hook cannot establish provenance, source availability, codec patent rights,
portable linkage or the licensing of every other tool. Test a clean installation
on the target system before release.

## Local verification

```sh
node --import tsx server/plugins/voice-audition.verify.ts
node scripts/desktop-ffmpeg.verify.mjs
node --import tsx server/redistribution.verify.ts
npm run build
node --import tsx server/redistribution.verify.ts dist
```

Check the actual desktop artifact separately. Open every notice without a
network connection. Confirm that the release includes `legal/FFmpeg-build.txt`
and the expected FFmpeg executable in `app.asar.unpacked/node_modules/ffmpeg-static`.
Test import, waveform extraction, captions and a short video export on each target.
