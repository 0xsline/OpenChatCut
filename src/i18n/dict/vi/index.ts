// VI dictionary assembly (mirrors dict/en/index.ts; loaded by dictRegistry as vi.VI).
// templates-data is a Bao Studio extra (no EN counterpart) and is loaded first so
// shared keys keep the behavior of the matching fragments.
import templatesData from './templates-data';
import audio from './audio';
import captions from './captions';
import chat from './chat';
import components from './components';
import editor from './editor';
import exportPanel from './exportPanel';
import fx from './fx';
import generate from './generate';
import library from './library';
import media from './media';
import progress from './progress';
import review from './review';
import script from './script';
import settings from './settings';
import timeline from './timeline';
import topbar from './topbar';
import transcript from './transcript';

export const VI: Record<string, string> = Object.assign(
  {},
  templatesData,
  audio, captions, chat, components, editor, exportPanel, fx, generate,
  library, media, progress, review, script, settings, timeline, topbar, transcript,
);

export default VI;
