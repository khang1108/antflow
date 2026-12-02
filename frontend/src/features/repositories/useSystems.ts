import { useCallback, useEffect, useState } from 'react';
import { systemsApi, type SystemDto, type SystemsListDto } from '@/shared/api/systemsApi';

/** Shared by the repository cards (badge) and the systems panel; one fetch per page. */
export function useSystems(): { data: SystemsListDto | null; reload: () => Promise<void>; error: string | null } {
  const [data, setData] = useState<SystemsListDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    try {
      setData(await systemsApi.list());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load systems');
    }
  }, []);
  useEffect(() => {
    const timer = window.setTimeout(() => void reload(), 0);
    return () => window.clearTimeout(timer);
  }, [reload]);
  return { data, reload, error };
}

export function systemOf(data: SystemsListDto | null, targetId: string): SystemDto | null {
  return data?.systems.find((s) => s.members.some((m) => m.targetId === targetId)) ?? null;
}

