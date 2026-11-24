export interface Organization {
  id: string;
  name: string;
  slug: string;
  createdAt: string;
}

export interface HumanPrincipal {
  id: string;
  orgId: string;
  displayName: string;
  email: string;
  initials: string;
  roles: string[];
  authSource: 'local_session' | 'oidc';
}

export interface AuditEvent {
  id: string;
  orgId: string;
  actorId: string;
  workerId?: string;
  action: string;
  target: string;
  outcome: 'allowed' | 'denied' | 'recorded';
  correlationId: string;
  evidence: Record<string, unknown>;
  timestamp: string;
}
