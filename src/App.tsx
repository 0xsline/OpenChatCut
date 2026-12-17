
import { useEffect, useState } from 'react';
import { useT } from './i18n/locale';
import {
  syncAgentBackends,
  useAgentBackendSync,
  useAppRoute,
  useProjects,
} from './app/appShell';
import { AppSplash, DashboardRoute, EditorRoute } from './app/AppViews';
import { BaoLoginGate } from './components/auth/BaoLoginGate';
import { getBaoStudioToken, subscribeBaoStudioToken, setBaoStudioToken } from './baoStudioSession';
import { useInferenceWarmup } from './hooks/useInferenceWarmup';
import { useUiScaleShortcuts } from './hooks/useUiScaleShortcuts';

export default function App() {
  const t = useT();
  const route = useAppRoute();
  useAgentBackendSync();
  // No warmup where the editor can't open (insecure context, see editorAccess).
  useInferenceWarmup(route.name === 'editor' && window.isSecureContext);
  useUiScaleShortcuts();
  const { projects, refresh } = useProjects();

  // Khôi phục tv_token từ localStorage khi load trang (đảm bảo session không bị mất)
  useEffect(() => {
    const saved = getBaoStudioToken();
    if (saved) {
      // Optional: có thể fetch '/api/keys' để verify token validity nếu cần
      // Tuy nhiên, token được lưu bởi baoStudioSession là authorative cho editor
    }
  }, []);

  // Standalone entry (edit.baobaooo.com opened directly, not embedded):

  // Standalone entry (edit.baobaooo.com opened directly, not embedded):
  // without a Bao Studio tv_token the tenant APIs return 401 and the app
  // would sit on the splash forever. Brief grace lets the iframe
  // postMessage token arrive first; then show the direct login gate.
  const [token, setToken] = useState<string>(() => getBaoStudioToken());
  const [graceDone, setGraceDone] = useState(false);
  useEffect(() => subscribeBaoStudioToken(() => setToken(getBaoStudioToken())), []);
  useEffect(() => {
    const timer = window.setTimeout(() => setGraceDone(true), 1200);
    return () => window.clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (!token) return;
    void refresh();
    void syncAgentBackends(() => true);
  }, [token, refresh]);

  if (!token && graceDone) {
    return <BaoLoginGate onSuccess={() => setToken(getBaoStudioToken())} />;
  }
  if (!projects) return <AppSplash text={t('加载中…')} />;
  if (route.name === 'editor') {
    return <EditorRoute route={route} projects={projects} refresh={refresh} />;
  }
  return <DashboardRoute projects={projects} refresh={refresh} />;
}
