import {
  type InspectorSelection
} from '@/features/fleet/components/snippetRequest';

interface InspectorSelectionKindProps {
  selection: InspectorSelection;
}

export function InspectorSelectionKind({
  selection,
}: InspectorSelectionKindProps) {
  return (
    <>
      {selection.kind === 'fleet_service'
        ? 'Service Node (L1)'
        : selection.kind === 'l2_node'
          ? `${selection.node.kind} (L2)`
          : `Edge · ${selection.edge.relation}`}
    </>
  );
}
