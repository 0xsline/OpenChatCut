import { useCallback, useEffect, useRef, useState } from 'react';
import type { AntigravityAgentModel, AntigravityAgentStatus } from '../../../shared/antigravity-agent';
import { fetchAntigravityModels, fetchAntigravityStatus } from '../../agent/antigravity/client';
import { applyAntigravityAgentStatus } from '../../agent/model-selection';

interface RemoteStatusState {
  readonly status: AntigravityAgentStatus | null;
  readonly loading: boolean;
  readonly error: string | null;
}

interface RemoteStatusControl {
  readonly state: RemoteStatusState;
  readonly refresh: (silent?: boolean) => Promise<AntigravityAgentStatus | null>;
}

export interface AntigravitySettingsController {
  readonly status: AntigravityAgentStatus | null;
  readonly loading: boolean;
  readonly error: string | null;
  readonly modelBusy: boolean;
  readonly modelError: string | null;
  readonly models: readonly AntigravityAgentModel[];
  readonly refresh: () => Promise<AntigravityAgentStatus | null>;
  readonly discoverModels: () => Promise<readonly AntigravityAgentModel[]>;
}

const SERVICE_ERROR = 'Unable to reach the Antigravity service. Check that the local server is running.';
const MODELS_ERROR = 'Unable to load Antigravity models. Try again shortly.';
const EMPTY_MODELS: readonly AntigravityAgentModel[] = [];

interface ModelsFetchState {
  readonly models: readonly AntigravityAgentModel[];
  readonly busy: boolean;
  readonly loaded: boolean;
  readonly error: string | null;
}

const INITIAL_MODELS_STATE: ModelsFetchState = {
  models: EMPTY_MODELS,
  busy: false,
  loaded: false,
  error: null,
};

function useAntigravityStatusControl(): RemoteStatusControl {
  const mounted = useRef(false);
  const requestGeneration = useRef(0);
  const [state, setState] = useState<RemoteStatusState>({ status: null, loading: true, error: null });

  useEffect(() => {
    mounted.current = true;
    const generation = ++requestGeneration.current;
    let alive = true;
    fetchAntigravityStatus()
      .then((status) => {
        if (alive && generation === requestGeneration.current) {
          setState({ status, loading: false, error: null });
        }
      })
      .catch(() => {
        if (alive && generation === requestGeneration.current) {
          setState((current) => ({ ...current, loading: false, error: SERVICE_ERROR }));
        }
      });
    return () => {
      alive = false;
      mounted.current = false;
    };
  }, []);

  const refresh = useCallback(async (silent = false): Promise<AntigravityAgentStatus | null> => {
    const generation = ++requestGeneration.current;
    if (!silent) setState((current) => ({ ...current, loading: true, error: null }));
    try {
      const status = await fetchAntigravityStatus();
      if (mounted.current && generation === requestGeneration.current) {
        setState({ status, loading: false, error: null });
      }
      return status;
    } catch {
      if (mounted.current && generation === requestGeneration.current) {
        setState((current) => ({ ...current, loading: false, error: SERVICE_ERROR }));
      }
      return null;
    }
  }, []);

  return { state, refresh };
}

function useAntigravityModels(autoDiscover: boolean) {
  const mounted = useRef(false);
  const requestGeneration = useRef(0);
  const [state, setState] = useState<ModelsFetchState>(INITIAL_MODELS_STATE);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const discoverModels = useCallback(async (): Promise<readonly AntigravityAgentModel[]> => {
    const generation = ++requestGeneration.current;
    setState((current) => ({ ...current, busy: true, error: null }));
    try {
      const response = await fetchAntigravityModels();
      if (generation !== requestGeneration.current) return EMPTY_MODELS;
      if (response.error) {
        if (mounted.current) {
          setState((current) => ({
            ...current,
            busy: false,
            error: `Failed to load models: ${response.error}`,
          }));
        }
        return EMPTY_MODELS;
      }
      if (mounted.current) {
        setState({ models: response.models, busy: false, loaded: true, error: null });
      }
      return response.models;
    } catch {
      if (generation === requestGeneration.current && mounted.current) {
        setState((current) => ({ ...current, busy: false, error: MODELS_ERROR }));
      }
      return EMPTY_MODELS;
    }
  }, []);

  useEffect(() => {
    const generation = ++requestGeneration.current;
    let alive = true;
    if (!autoDiscover) {
      void Promise.resolve().then(() => {
        if (alive && mounted.current && generation === requestGeneration.current) {
          setState(INITIAL_MODELS_STATE);
        }
      });
      return () => { alive = false; };
    }
    void Promise.resolve().then(async () => {
      if (!alive || generation !== requestGeneration.current) return;
      setState({ models: EMPTY_MODELS, busy: true, loaded: false, error: null });
      try {
        const response = await fetchAntigravityModels();
        if (!alive || generation !== requestGeneration.current) return;
        if (response.error) {
          setState({
            models: EMPTY_MODELS,
            busy: false,
            loaded: false,
            error: `Failed to load models: ${response.error}`,
          });
          return;
        }
        setState({ models: response.models, busy: false, loaded: true, error: null });
      } catch {
        if (alive && generation === requestGeneration.current) {
          setState({ models: EMPTY_MODELS, busy: false, loaded: false, error: MODELS_ERROR });
        }
      }
    });
    return () => { alive = false; };
  }, [autoDiscover]);

  return {
    models: autoDiscover ? state.models : EMPTY_MODELS,
    busy: autoDiscover ? state.busy : false,
    loaded: autoDiscover ? state.loaded : false,
    error: autoDiscover ? state.error : null,
    discoverModels,
  };
}

export function useAntigravitySettings(
  savedModel?: string,
  savedReasoningEffort?: string,
): AntigravitySettingsController {
  const remote = useAntigravityStatusControl();
  const signedIn = remote.state.status?.installed === true && remote.state.status.account?.loggedIn === true;
  const models = useAntigravityModels(signedIn);
  useEffect(() => {
    if (!remote.state.status) return;
    const discovered = !signedIn ? EMPTY_MODELS : models.loaded ? models.models : undefined;
    applyAntigravityAgentStatus(remote.state.status, savedModel, savedReasoningEffort, discovered);
  }, [models.loaded, models.models, remote.state.status, savedModel, savedReasoningEffort, signedIn]);
  return {
    status: remote.state.status,
    loading: remote.state.loading,
    error: remote.state.error,
    modelBusy: models.busy,
    modelError: models.error,
    models: models.models,
    refresh: remote.refresh,
    discoverModels: models.discoverModels,
  };
}
