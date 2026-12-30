import assert from 'node:assert/strict';
import { doubaoVoice, minimaxVoiceBody, minimaxVoiceResult, resolveXiaomiVoice, xiaomiVoice } from './voice-providers.ts';
import { validateVoiceRequest } from './voice.ts';
import { generateAiVoice } from './voice-ai-sdk.ts';
import type { VoiceOptions } from './voice-types.ts';

const mm = validateVoiceRequest({
  provider: 'minimax',
  text: '你好',
  voiceId: '',
  speed: 1.1,
  pitch: -2,
  volume: 1.5,
  emotion: 'calm',
  sampleRate: 44_100,
  audioFormat: 'flac',
  channel: 2,
  languageBoost: 'Chinese',
  textNormalization: true,
  pronunciations: ['OpenChatCut/(open chat cut)'],
  timbreWeights: [{ voiceId: 'female-yujie', weight: 70 }, { voiceId: 'female-shaonv', weight: 30 }],
  voiceModify: { pitch: 10, intensity: -10, effect: 'robotic' },
  subtitleEnable: true,
});
assert.equal(mm.provider, 'minimax');
assert.equal(mm.pitch, -2);
assert.equal(mm.volume, 1.5);
assert.equal(mm.audioFormat, 'flac');
assert.equal(mm.timbreWeights?.length, 2);
const mmBody = minimaxVoiceBody('speech-2.6-hd', mm);
assert.equal((mmBody.voice_setting as Record<string, unknown>).text_normalization, true);
assert.equal(mmBody.text_normalization, undefined);
assert.equal((mmBody.audio_setting as Record<string, unknown>).bitrate, undefined);

const streamed = validateVoiceRequest({
  provider: 'minimax', text: 'stream it', voiceId: 'female-yujie', audioFormat: 'mp3', stream: true,
  forceCbr: true, excludeAggregatedAudio: true, subtitleEnable: true, subtitleType: 'word_streaming',
});
const streamedBody = minimaxVoiceBody('speech-2.6-hd', streamed);
assert.equal(streamedBody.stream, true);
assert.equal((streamedBody.stream_options as Record<string, unknown>).exclude_aggregated_audio, true);
assert.equal((streamedBody.audio_setting as Record<string, unknown>).force_cbr, true);
const sse = [
  'data: {"data":{"audio":"6162","status":1},"base_resp":{"status_code":0}}',
  'data: {"data":{"audio":"63","status":1},"base_resp":{"status_code":0}}',
  'data: {"data":{"status":2,"subtitle_file":"https://example.com/subtitles.json"},"base_resp":{"status_code":0}}',
  'data: [DONE]',
].join('\n');
const parsed = minimaxVoiceResult(sse, true, true);
assert.equal(parsed.audio.toString(), 'abc');
assert.equal(parsed.subtitleUrl, 'https://example.com/subtitles.json');

assert.throws(
  () => validateVoiceRequest({ provider: 'minimax', text: 'x', voiceId: 'a', volume: 11 }),
  /greater than 0 and at most 10/,
);
assert.throws(
  () => validateVoiceRequest({ provider: 'minimax', text: 'x', voiceId: 'a', pitch: 13 }),
  /pitch must be between -12 and 12/,
);
assert.throws(
  () => validateVoiceRequest({ provider: 'minimax', text: 'x', voiceId: 'a', audioFormat: 'flac', bitrate: 128_000 }),
  /bitrate applies to MP3 only/,
);
assert.throws(
  () => validateVoiceRequest({ provider: 'minimax', text: 'x', voiceId: 'a', forceCbr: true }),
  /forceCbr requires stream=true and audioFormat=mp3/,
);
assert.throws(
  () => validateVoiceRequest({ provider: 'minimax', text: 'x', voiceId: 'a', subtitleType: 'word' }),
  /subtitleType requires subtitleEnable=true/,
);
assert.throws(
  () => validateVoiceRequest({ provider: 'minimax', text: 'x', voiceId: 'a', languageBoost: 'Klingon' as never }),
  /unsupported MiniMax languageBoost/,
);
const eleven = validateVoiceRequest({
  provider: 'elevenlabs', text: 'Hello', voiceId: 'peter', similarityBoost: 0.8,
  style: 0.2, useSpeakerBoost: true, languageCode: 'en', seed: 42,
  outputFormat: 'wav_44100', optimizeStreamingLatency: 2, enableLogging: false,
  applyTextNormalization: 'on', previousText: 'Before', nextText: 'After',
  pronunciationDictionaryLocators: [{ pronunciationDictionaryId: 'dict', versionId: 'v1' }],
});
assert.equal(eleven.outputFormat, 'wav_44100');
assert.equal(eleven.seed, 42);
assert.throws(
  () => validateVoiceRequest({ provider: 'elevenlabs', text: 'hi', voiceId: 'peter', outputFormat: 'wav' }),
  /unsupported ElevenLabs outputFormat/,
);
assert.throws(
  () => validateVoiceRequest({ provider: 'minimax', text: 'x', voiceId: 'a', emotion: 'calm', speedRatio: 1.2 }),
  /MiniMax does not accept ElevenLabs\/Doubao-only/,
);
assert.throws(
  () => validateVoiceRequest({ provider: 'elevenlabs', text: 'hi', voiceId: 'peter', volume: 2 }),
  /ElevenLabs does not accept/,
);

const doubao = validateVoiceRequest({
  provider: 'doubao',
  text: '你好',
  voiceId: 'vivi',
  pitch: 1,
  speedRatio: 1.1,
  loudnessRatio: 1.2,
});
assert.equal(doubao.provider, 'doubao');
assert.throws(
  () => validateVoiceRequest({ provider: 'doubao', text: '你好', voiceId: 'vivi', emotion: 'happy' }),
  /Doubao \(seed-audio-1\.0\) accepts only/,
);

const inworld = validateVoiceRequest({ provider: 'inworld', text: 'Hello', voiceId: 'Dennis', modelId: 'inworld-tts-2' });
assert.equal(inworld.provider, 'inworld');
assert.equal(inworld.modelId, 'inworld-tts-2');
assert.throws(
  () => validateVoiceRequest({ provider: 'inworld', text: 'x'.repeat(2_001), voiceId: 'Dennis' }),
  /Inworld TTS text must be at most 2000 characters/,
);
assert.throws(
  () => validateVoiceRequest({ provider: 'inworld', text: 'hi', voiceId: 'Dennis', pitch: 1 }),
  /Inworld only accepts text, voiceId, and modelId/,
);

const fishAudio = validateVoiceRequest({ provider: 'fishaudio', text: 'Hello', voiceId: 'ref-123' });
assert.equal(fishAudio.provider, 'fishaudio');
assert.throws(
  () => validateVoiceRequest({ provider: 'fishaudio', text: 'hi', voiceId: 'ref-123', emotion: 'calm' }),
  /Fish Audio only accepts text, voiceId, and modelId/,
);

const speechify = validateVoiceRequest({ provider: 'speechify', text: 'Hello', voiceId: 'george', modelId: 'simba-english' });
assert.equal(speechify.provider, 'speechify');
assert.throws(
  () => validateVoiceRequest({ provider: 'speechify', text: 'hi', voiceId: 'george', volume: 2 }),
  /Speechify only accepts text, voiceId, and modelId/,
);

const aiOptions: VoiceOptions = {
  elevenBaseUrl: '', elevenApiKey: '', elevenModel: '',
  doubaoBaseUrl: '', doubaoApiKey: '', doubaoModel: '', doubaoVoiceId: '',
  minimaxBaseUrl: '', minimaxApiKey: '', minimaxModel: '',
  inworldBaseUrl: '', inworldApiKey: '', inworldModel: '',
  fishAudioBaseUrl: '', fishAudioApiKey: '', fishAudioModel: '',
  speechifyBaseUrl: '', speechifyApiKey: '', speechifyModel: '',
  xiaomiBaseUrl: '', xiaomiApiKey: '', xiaomiModel: '', xiaomiVoiceId: '',
  ai: {
    openaiBaseUrl: 'https://api.openai.test',
    openaiApiKey: 'openai-test-key',
    openaiModel: 'gpt-4o-mini-tts',
    geminiBaseUrl: 'https://generativelanguage.googleapis.test',
    geminiApiKey: 'gemini-test-key',
    geminiModel: 'gemini-3.8-flash-tts',
    mistralBaseUrl: 'https://api.mistral.test/v1',
    mistralApiKey: 'mistral-test-key',
    mistralModel: 'voxtral-mini-tts-2603',
    cartesiaApiKey: 'cartesia-test-key',
    cartesiaModel: 'sonic-3',
  },
};
const doubaoOptions: VoiceOptions = {
  ...aiOptions,
  doubaoBaseUrl: 'https://openspeech.test',
  doubaoApiKey: 'doubao-key',
  doubaoModel: 'seed-audio-1.0',
  doubaoVoiceId: 'S_DefaultSpeaker',
};
{
  const originalDoubaoFetch = globalThis.fetch;
  const speakers: string[] = [];
  globalThis.fetch = async (_input, init) => {
    const body = JSON.parse(String(init?.body ?? '{}')) as { references?: Array<{ speaker?: string }> };
    speakers.push(body.references?.[0]?.speaker ?? '');
    return Response.json({ audio: Buffer.from('doubao').toString('base64') });
  };
  try {
    const custom = validateVoiceRequest({ provider: 'doubao', text: '你好', voiceId: 'S_5wulnA7i2' });
    assert.equal((await doubaoVoice(doubaoOptions, custom)).toString(), 'doubao');
    const alias = validateVoiceRequest({ provider: 'doubao', text: '你好', voiceId: 'vivi' });
    await doubaoVoice(doubaoOptions, alias);
    const fallback = validateVoiceRequest({ provider: 'doubao', text: '你好', voiceId: '' });
    await doubaoVoice(doubaoOptions, fallback);
    assert.deepEqual(speakers, ['S_5wulnA7i2', 'zh_female_vv_uranus_bigtts', 'S_DefaultSpeaker'],
      'raw speaker passes through, aliases resolve, and the Settings default fills an omitted voiceId');
    await assert.rejects(() => doubaoVoice({ ...doubaoOptions, doubaoVoiceId: '' }, fallback),
      /Doubao voiceId is required/);
  } finally {
    globalThis.fetch = originalDoubaoFetch;
  }
}

const xiaomiDefault = validateVoiceRequest({ provider: 'xiaomi', text: '你好' });
assert.equal(xiaomiDefault.provider, 'xiaomi');
assert.equal(xiaomiDefault.outputFormat, 'wav');
assert.equal(xiaomiDefault.sampleRate, 24_000);
assert.throws(
  () => validateVoiceRequest({ provider: 'xiaomi', text: '你好', voiceId: 'mimo_default', speed: 1 }),
  /Xiaomi MiMo TTS only accepts text, voiceId, modelId, and instructions/,
);
assert.equal(resolveXiaomiVoice('bingtang'), '冰糖');
assert.equal(resolveXiaomiVoice('Mia'), 'Mia');
assert.equal(resolveXiaomiVoice('custom-voice'), 'custom-voice');

const xiaomiOptions: VoiceOptions = {
  ...aiOptions,
  xiaomiBaseUrl: 'https://xiaomi.test/v1/',
  xiaomiApiKey: 'xiaomi-key',
  xiaomiModel: 'mimo-v2.5-tts',
  xiaomiVoiceId: '',
};
interface XiaomiBody {
  model?: string;
  messages?: Array<{ role?: string; content?: string }>;
  audio?: { format?: string; voice?: string };
  stream?: boolean;
}
{
  const originalXiaomiFetch = globalThis.fetch;
  const requests: Array<{ url: string; auth: string | null; body: XiaomiBody }> = [];
  globalThis.fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    const headers = new Headers(init?.headers);
    requests.push({ url, auth: headers.get('authorization'), body: JSON.parse(String(init?.body ?? '{}')) as XiaomiBody });
    return Response.json({ choices: [{ message: { audio: { data: Buffer.from('xiaomi-audio').toString('base64') } } }] });
  };
  try {
    const preset = validateVoiceRequest({ provider: 'xiaomi', text: '你好', voiceId: 'bingtang', instructions: '温柔一点' });
    assert.equal((await xiaomiVoice(xiaomiOptions, preset)).toString(), 'xiaomi-audio');
    await xiaomiVoice(xiaomiOptions, xiaomiDefault);
    await xiaomiVoice({ ...xiaomiOptions, xiaomiVoiceId: 'Mia' }, xiaomiDefault);
    assert.equal(requests[0]!.url, 'https://xiaomi.test/v1/chat/completions');
    assert.equal(requests[0]!.auth, 'Bearer xiaomi-key');
    assert.equal(requests[0]!.body.model, 'mimo-v2.5-tts');
    assert.equal(requests[0]!.body.stream, false);
    assert.deepEqual(requests[0]!.body.audio, { format: 'wav', voice: '冰糖' });
    assert.deepEqual(requests[0]!.body.messages, [
      { role: 'user', content: '温柔一点' },
      { role: 'assistant', content: '你好' },
    ]);
    assert.equal(requests[1]!.body.audio?.voice, 'mimo_default', 'default voice fills an omitted voiceId');
    assert.equal(requests[1]!.body.messages?.length, 1, 'no user message without instructions');
    assert.equal(requests[2]!.body.audio?.voice, 'Mia', 'Settings default voice fills an omitted voiceId');

    const design = validateVoiceRequest({
      provider: 'xiaomi', text: '欢迎回来', modelId: 'mimo-v2.5-tts-voicedesign', instructions: '低沉磁性的中年男声',
    });
    await xiaomiVoice(xiaomiOptions, design);
    const designBody = requests[3]!.body;
    assert.equal(designBody.model, 'mimo-v2.5-tts-voicedesign');
    assert.equal(designBody.audio?.voice, undefined, 'voicedesign omits voice');
    assert.deepEqual(designBody.messages, [
      { role: 'user', content: '低沉磁性的中年男声' },
      { role: 'assistant', content: '欢迎回来' },
    ]);
    const noInstructions = validateVoiceRequest({ provider: 'xiaomi', text: 'x', modelId: 'mimo-v2.5-tts-voicedesign' });
    await assert.rejects(() => xiaomiVoice(xiaomiOptions, noInstructions), /voice design requires instructions/);

    const clone = validateVoiceRequest({
      provider: 'xiaomi', text: '克隆声音', voiceId: 'data:audio/mpeg;base64,SUQz', modelId: 'mimo-v2.5-tts-voiceclone',
    });
    await xiaomiVoice(xiaomiOptions, clone);
    assert.equal(requests[4]!.body.audio?.voice, 'data:audio/mpeg;base64,SUQz');
    assert.equal(requests[4]!.body.model, 'mimo-v2.5-tts-voiceclone');
    const badClone = validateVoiceRequest({
      provider: 'xiaomi', text: '克隆声音', voiceId: 'not-a-data-url', modelId: 'mimo-v2.5-tts-voiceclone',
    });
    await assert.rejects(() => xiaomiVoice(xiaomiOptions, badClone), /voice clone requires voiceId to be an audio data URL/);
    for (const payload of ['', '!!!!', 'abcd=', 'A'.repeat(10_000_004)]) {
      await assert.rejects(() => xiaomiVoice(xiaomiOptions, {
        ...clone, voiceId: 'data:audio/wav;base64,' + payload,
      }), /base64/i);
    }
    await assert.rejects(() => xiaomiVoice({ ...xiaomiOptions, xiaomiVoiceId: clone.voiceId },
      { ...clone, voiceId: '' }), /voice clone requires/);
    await assert.rejects(() => xiaomiVoice(xiaomiOptions, { ...preset, voiceId: clone.voiceId }), /built-in voice/);
    assert.equal(requests.length, 5, 'bad samples never reach the provider');
    globalThis.fetch = async () => Response.json({ error: { message: clone.voiceId } }, { status: 400 });
    await assert.rejects(() => xiaomiVoice(xiaomiOptions, clone),
      (error: Error) => error.message.includes('400') && !error.message.includes(clone.voiceId));
    await assert.rejects(() => xiaomiVoice({ ...xiaomiOptions, xiaomiApiKey: '' }, validateVoiceRequest({ provider: 'xiaomi', text: 'x' })),
      /Xiaomi MiMo TTS is not configured/);
  } finally {
    globalThis.fetch = originalXiaomiFetch;
  }
}

const openAiRequest = validateVoiceRequest({
  provider: 'openai',
  text: 'Hello from OpenChatCut',
  voiceId: 'alloy',
  instructions: 'Speak calmly',
  speed: 1.1,
  outputFormat: 'mp3',
});
const originalFetch = globalThis.fetch;
try {
  let requestSeen = false;
  globalThis.fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    assert.equal(url, 'https://api.openai.test/v1/audio/speech');
    assert.equal(init?.method, 'POST');
    assert.equal(typeof init?.body, 'string');
    const body = JSON.parse(init.body as string) as Record<string, unknown>;
    assert.equal(body.model, 'gpt-4o-mini-tts');
    assert.equal(body.voice, 'alloy');
    assert.equal(body.instructions, 'Speak calmly');
    requestSeen = true;
    return new Response(Buffer.from([1, 2, 3]), {
      headers: { 'Content-Type': 'audio/mpeg' },
    });
  };
  const generated = await generateAiVoice(aiOptions, openAiRequest);
  assert.equal(requestSeen, true);
  assert.deepEqual([...generated.bytes], [1, 2, 3]);
  assert.equal(generated.codec, 'mp3');
} finally {
  globalThis.fetch = originalFetch;
}

console.log('voice.verify: ok (provider validation + Xiaomi MiMo TTS + OpenAI AI SDK request)');
