import { useEffect, useRef, useState } from 'react';
import type { VoiceAudition } from '../../../shared/voice-auditions';
import { useT } from '../../i18n/locale';

// The widget is untrusted input. Show the actual provider and alias, even if
// the visible agent-written title differs. No project material is submitted.
export function VoiceAuditionControl({ preset }: { preset: VoiceAudition }) {
  const t = useT();
  const [state, setState] = useState<'idle' | 'confirm' | 'busy' | 'unconfigured' | 'error'>('idle');
  const [src, setSrc] = useState('');
  const current = useRef<AbortController | null>(null);
  const objectUrl = useRef('');
  const provider = preset.provider === 'doubao' ? t('豆包') : 'ElevenLabs';
  const name = provider + ' · ' + preset.voiceId;

  useEffect(() => () => {
    current.current?.abort();
    if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
  }, []);

  async function generate() {
    if (current.current) return;
    const controller = new AbortController();
    current.current = controller;
    setState('busy');
    try {
      const response = await fetch('/generate/voice', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ audition: preset.path, confirmed: true }),
        signal: controller.signal,
      });
      if (response.status === 409) {
        setState('unconfigured');
        return;
      }
      if (!response.ok || !response.headers.get('content-type')?.startsWith('audio/')) {
        throw new Error('Preview unavailable');
      }
      const audio = await response.blob();
      if (!audio.size) throw new Error('Empty preview');
      if (controller.signal.aborted) return;
      objectUrl.current = URL.createObjectURL(audio);
      setSrc(objectUrl.current);
      setState('idle');
    } catch {
      if (!controller.signal.aborted) setState('error');
    } finally {
      current.current = null;
    }
  }

  if (src) {
    return <audio controls autoPlay src={src} aria-label={name} className="cc-widget-media-audio"
      onError={() => {
        URL.revokeObjectURL(src);
        objectUrl.current = '';
        setSrc('');
        setState('error');
      }} />;
  }
  return (
    <div className="cc-widget-audition">
      {state === 'confirm' ? (
        <>
          <span>{name} · “{preset.text}”</span>
          <span>{t('将使用你的配音服务生成这句试听，服务商可能扣费。')}</span>
          <div>
            <button type="button" onClick={generate}>{t('确认生成试听')}</button>
            <button type="button" onClick={() => setState('idle')}>{t('取消')}</button>
          </div>
        </>
      ) : (
        <>
          <button type="button" disabled={state === 'busy'} onClick={() => setState('confirm')}>
            {state === 'busy' ? t('正在生成试听…') : t('试听音色')} · {name}
          </button>
          {state === 'unconfigured' && <span role="status">{t('请先在设置中配置对应的配音服务。')}</span>}
          {state === 'error' && <span role="alert">{t('试听暂不可用，请检查音色和服务设置。')}</span>}
        </>
      )}
    </div>
  );
}
