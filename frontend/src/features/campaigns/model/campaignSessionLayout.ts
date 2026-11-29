import type { CampaignSession } from './campaignWorkspace';

export function campaignSessionPositions(sessions: readonly CampaignSession[]) {
  const positions = new Map<string, { x: number; y: number }>();
  if (sessions.length <= 5) {
    const original = [{ x: 245, y: 0 }, { x: 0, y: 90 }, { x: 245, y: 90 }, { x: 490, y: 90 }, { x: 245, y: 180 }];
    sessions.forEach((session, index) => positions.set(session.id, original[index] ?? { x: 0, y: index * 90 }));
    return positions;
  }
  const byId = new Map(sessions.map((session) => [session.id, session]));
  const levels = new Map<number, CampaignSession[]>();
  sessions.forEach((session) => {
    const visited = new Set([session.id]);
    let parent = session.parentId; let depth = 0;
    while (parent && byId.has(parent) && !visited.has(parent)) {
      visited.add(parent); depth++; parent = byId.get(parent)?.parentId;
    }
    const row = levels.get(depth) ?? []; row.push(session); levels.set(depth, row);
  });
  levels.forEach((row, depth) => row.forEach((session, index) => positions.set(session.id, { x: (index - (row.length - 1) / 2) * 230, y: depth * 120 })));
  return positions;
}
