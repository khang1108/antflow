import { ChannelBridgeNode } from '@/features/fleet/nodes/ChannelBridgeNode';
import { GroupRankHeaderNode } from '@/features/fleet/nodes/GroupRankHeaderNode';
import { SecurityEntityNode } from '@/features/fleet/nodes/SecurityEntityNode';
import { ServiceFleetNode } from '@/features/fleet/nodes/ServiceFleetNode';

export const NODE_TYPES = {
  serviceFleet: ServiceFleetNode,
  securityEntity: SecurityEntityNode,
  channelBridge: ChannelBridgeNode,
  rankHeader: GroupRankHeaderNode,
} as const;
