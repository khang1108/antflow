import * as THREE from 'three';
import { DOORWAY_HALF_SPAN, type CampusRoomSpec } from '../../../simulation/campusLayout';
import type { OfficeSharedPalette } from '../paletteAndTextures';
import type { ResourceTracker } from '../resourceTracker';
import type { BuildStageRoomShellOptions } from '../roomShell';

export function addRoomWallDetails(
  options: BuildStageRoomShellOptions,
  room: CampusRoomSpec,
  tracker: ResourceTracker,
  w: number,
  palette: OfficeSharedPalette,
  hd: number,
  wallT: 0.35,
  group: THREE.Group,
  wallH: 2.95,
  hw: number,
) {
  // Optional skyline windows or architectural wall ribs
  if (options.wallStyle === 'windows' && !room.doorways.north) {
    const frameGeo = tracker.trackGeo(new THREE.BoxGeometry(3.12, 1.42, 0.12));
    const paneGeo = tracker.trackGeo(new THREE.PlaneGeometry(2.9, 1.22));
    const xs = w >= 22 ? [-6.5, 0, 6.5] : [-5.6, 5.6];
    xs.forEach((wx, idx) => {
      const frame = new THREE.Mesh(frameGeo, palette.matMonitorBody);
      frame.position.set(wx, 1.92, -hd + wallT + 0.02);
      const pane = new THREE.Mesh(
        paneGeo,
        palette.matWindows[idx % palette.matWindows.length]!,
      );
      pane.position.set(wx, 1.92, -hd + wallT + 0.09);
      group.add(frame, pane);
    });
  } else if (options.wallStyle === 'ribs') {
    const ribGeo = tracker.trackGeo(new THREE.BoxGeometry(0.16, wallH - 0.1, 0.12));
    for (const rx of [-hw + 1.4, -4.2, 4.2, hw - 1.4]) {
      if (room.doorways.north && Math.abs(rx) <= DOORWAY_HALF_SPAN + 0.3) continue;
      const rib = new THREE.Mesh(ribGeo, palette.matWallTrim);
      rib.position.set(rx, wallH / 2, -hd + wallT + 0.04);
      group.add(rib);
    }
  }
}
