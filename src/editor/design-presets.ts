import type { DesignStyle } from './types';
import { canonicalDesignId } from './legacy-builtins';

export interface DesignPreset {
  id: string;
  name: string;
  style: DesignStyle;
  thumbnailUrl?: string;
  scenarios?: string[];
}

// Names are also localization keys. Preset values are copied to the project on
// apply, so changing the catalog must never re-theme a saved project on open.
function palette(
  name: string,
  colors: string,
  heading: string,
  body: string,
  guide: string,
  chinese = 'Noto Sans SC',
): DesignPreset {
  const roles = ['background', 'text', 'accent', 'secondary', 'text secondary', 'background-chart'];
  return {
    id: 'palette-' + name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    name,
    style: {
      colors: colors.split(' ').map((hex, i) => ({ role: roles[i], value: '#' + hex })),
      fonts: [
        { role: 'heading', family: heading },
        { role: 'body', family: body },
        { role: 'Chinese', family: chinese },
      ],
      styleGuide: guide,
    },
  };
}

export const DESIGN_STYLE_PRESETS: DesignPreset[] = [
  palette(
    'Terracotta Editorial',
    '823E30 FFF7E8 F6B864 D58E63 EAD6C8 643022',
    'Lora',
    'Inter',
    'Set a generous left margin. Lift the serif headline from the baseline, then slide a copper rule toward the first statistic. Reserve amber for that number.',
    'Noto Serif SC',
  ),
  palette(
    'Retro Duotone Print',
    'F5E6C6 222F4A B73127 284E72 55525A EBDAB5',
    'Oswald',
    'Roboto',
    'Crop the photograph to the edge. Reduce it to ink and paper tones, then stamp a vermilion date in the empty corner on the next beat.',
  ),
  palette(
    'Highlighter Notebook',
    'FFFEF6 202939 FFE65C 397EA7 505B69 EAF2F5',
    'DM Sans',
    'Inter',
    'Align notes to a ruled baseline. Draw a translucent stripe behind one phrase after it has been read. Use a blue annotation to connect it to the example.',
  ),
  palette(
    'Soft Organic Gradient',
    'F2F5ED 203D36 B4DEBB F7C5A4 50635E E2EFEB',
    'Manrope',
    'DM Sans',
    'Anchor the copy in the quietest part of the frame. Move two feathered pools of color slowly in opposing directions while the copy stays fixed.',
  ),
  palette(
    'Doodle Explainer',
    'FFF6E5 241F31 C44B32 2C786A 62596B F9E8CF',
    'Nunito',
    'Roboto',
    'Build the drawing in the order the speaker mentions its parts. Let one hand-drawn arrow lead into each label and hold the final diagram.',
    'ZCOOL QingKe HuangYou',
  ),
  palette(
    'Emerald Deco',
    '092F2E FFF9E9 E6BD73 4DBBA3 BAD9CE 143D39',
    'Playfair Display',
    'Lato',
    'Construct a thin double frame from opposite corners. Center the title on the vertical axis and bring small gold labels in as pairs.',
    'Noto Serif SC',
  ),
  palette(
    'Black Yellow Type',
    '141413 F8F8F0 FFE339 E3A638 C1C2BE 292922',
    'Anton',
    'Inter',
    'Use short lines and tight tracking. Hit the action verb in yellow, leave a beat of stillness, then cut to the numeric payoff.',
  ),
  palette(
    'Electric Impact Type',
    '081031 F1F6FF 69E9FF FF6995 BCCAF5 18214D',
    'Barlow Condensed',
    'Roboto',
    'Lock the large word to the lower left. Snap a cyan duplicate into register within four frames. Keep the information line steady.',
  ),
  palette(
    'Acid Script Poster',
    '232031 F1ECEA D4FC41 FF87BC C5BDD1 342C45',
    'Caveat',
    'DM Sans',
    'Use one diagonal handwriting gesture across the poster. Keep dates and names horizontal. Reveal the signature with a narrow moving mask.',
    'ZCOOL XiaoWei',
  ),
  palette(
    'Neon Grid Commerce',
    '101A1E F5F9F7 A8F855 40E7CE B1C9C3 20312F',
    'Space Grotesk',
    'Inter',
    'Use a dim modular grid under a clear product silhouette. Give the price one bright cell. Light up each feature cell in demonstration order.',
  ),
  palette(
    'Pale Tech Dashboard',
    'F3F8FD 142D47 245FD0 188778 506278 FFFFFF',
    'Inter',
    'Roboto',
    'Share the same scale and baseline across charts. Display units beside their values, fill the bars together and delay the comparison label.',
  ),
  palette(
    'Liquid Aura',
    '14132C F8F6FF A69BFF 60E9D9 D3CDED 272244',
    'Manrope',
    'Inter',
    'Let a cool reflected glow drift around the edge of the subject. Fade the headline in at the darkest point and keep it sharply focused.',
  ),
  palette(
    'Grainy Heatwave',
    '271415 FFEDE3 FF7841 F2BF49 E4B8A5 3D201D',
    'Bebas Neue',
    'DM Sans',
    'Place a low orange horizon behind a condensed heading. Keep fine grain fixed to the frame. Sweep the warmth upward during a scene change.',
  ),
  palette(
    'Blush Watercolor',
    'FFFAF9 4A293F B64169 6A9285 785C6B FBE5E9',
    'Lora',
    'Nunito',
    'Pool pale washes at the edges of the page. Leave clean paper under the text. Introduce the caption a line at a time with soft fades.',
    'Noto Serif SC',
  ),
  palette(
    'Archive Typewriter',
    'EDE5D2 252420 963C2C 6E7049 5F5B50 E2D6BD',
    'Courier Prime',
    'Roboto Mono',
    'Stack place, date and testimony on one fixed-width grid. Type the date once and cut to the quotation. Hold long enough to read the source.',
  ),
  palette(
    'Cubist Collage',
    'FAEACD 25262B B54330 246D82 64544C EBD797',
    'Archivo Black',
    'Inter',
    'Divide the canvas into three angular planes. Slide each plane in from its nearest edge and pin a caption across their junction.',
  ),
  palette(
    'Redline Tech',
    '101319 F9F8F7 FF574C 91C2EA B1BBC8 242830',
    'Space Mono',
    'Inter',
    'Draw a single red measurement line beside the subject. Reveal ticks from the origin and settle the final value beside the tip.',
  ),
  palette(
    'Black & White Neon',
    '0B0C0F FDFDFD B3FC4A 42D0FD C0C1C6 202125',
    'Oswald',
    'Inter',
    'Desaturate the supporting image. Place a white title across open shadow and animate a single luminous stroke along its baseline.',
  ),
  palette(
    'Violet Aura',
    '18102D FCFAFF DDABFF 959EFF D8C7F4 291A44',
    'Outfit',
    'DM Sans',
    'Place the focal word over a soft violet halo. Scale the halo independently during the opening and leave supporting text still.',
  ),
  palette(
    'Warm Paper',
    'F8EFDD 362A24 97482D 788055 67594C F1DFC1',
    'Lora',
    'Lato',
    'Leave a wide inner margin for page numbers. Fade a serif heading above a fine divider. Keep the supporting photograph warm and low contrast.',
    'Noto Serif SC',
  ),
  palette(
    'Modern Editorial',
    'F2F0EA 20211F CD5419 F1C43C 585B57 E5E3DD',
    'Playfair Display',
    'Roboto',
    'Use a newspaper grid with a serif lead and quiet Roboto notes. Place the source under the graph. Mark a single decisive value in orange.',
    'Noto Serif SC',
  ),
  palette(
    'Orange Minimal',
    'FFFBF4 222221 E75A19 FBA653 5C5954 F6F0E5',
    'DM Sans',
    'Inter',
    'Keep a broad field of paper around a single statement. Sweep an orange block beneath the key word and let it rest before the cut.',
  ),
  palette(
    'Crimson Night Glass',
    '1D101A FFF7FB FF5D7C CF91A3 E0BFCA 361B2C',
    'Montserrat',
    'Inter',
    'Hold a translucent dark panel above a diffuse crimson light. Move the light behind the panel, keeping labels opaque and vertically aligned.',
  ),
  palette(
    'Jewel Deco',
    '21141D FFF1DC E4BD70 5AC2AB D5BABD 39242E',
    'Playfair Display',
    'Lora',
    'Use gold hairlines to bracket a compact title. Reveal ruby and teal details in alternating pairs. Close the frame around the final credit.',
    'Noto Serif SC',
  ),
];

export function findPreset(id: string): DesignPreset | undefined {
  const next = canonicalDesignId(id);
  return DESIGN_STYLE_PRESETS.find((entry) => entry.id === next);
}
