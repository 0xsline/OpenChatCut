import { registerRoot } from 'remotion';
import { alwaysSoftwareVideoDecode } from '../src/media/softwareVideoDecode';
import { Root } from './Root';

alwaysSoftwareVideoDecode();
registerRoot(Root);
