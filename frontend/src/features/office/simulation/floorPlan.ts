export {
  FLOOR_WIDTH,
  FLOOR_DEPTH,
  FLOOR_MIN_X,
  FLOOR_MAX_X,
  FLOOR_MIN_Z,
  FLOOR_MAX_Z,
  GRID_CELL_SIZE,
  GRID_COLS,
  GRID_ROWS,
  type OfficeZoneMeta,
  OFFICE_ZONES,
  type OfficeRoomKind,
  type WalkableGrid,
} from './floor/bounds';
export {
  POD_X_POSITIONS,
  POD_A_DESK_Z,
  POD_A_SEAT_Z,
  POD_B_DESK_Z,
  POD_B_SEAT_Z,
  WORKSTATION_PAIRS,
} from './floor/workstations';
export {
  SERVICE_POD_STATIONS,
  OFFICE_ANCHORS,
  OFFICE_ANCHORS_BY_ID,
} from './floor/anchors';
export {
  type ObstacleBox,
  OFFICE_OBSTACLES,
  SERVICE_POD_OBSTACLES,
} from './floor/obstacles';
export {
  createCampusWalkableGrid,
} from './floor/campusWalkableGrid';
export {
  createWalkableGrid,
} from './floor/walkableGrid';
