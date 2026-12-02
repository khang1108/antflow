import type { HumanPrincipal, Organization } from '@/domain/entities/audit';
import { Avatar } from '@/shared/ui/Avatar';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { Save } from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';
import { type FormEvent } from 'react';

interface WorkspaceProfileFormProps {
  handleSaveProfile: (event: FormEvent) => Promise<void>;
  principal: HumanPrincipal;
  organization: Organization;
  roles: string[];
  saveError: string | null;
  orgName: string;
  setSaveError: Dispatch<SetStateAction<string | null>>;
  setOrgNameDraft: Dispatch<SetStateAction<string | null>>;
  isOrgAdmin: boolean;
  saving: boolean;
  INPUT_CLASS: "af-capsule-input w-full";
  principalName: string;
  setPrincipalNameDraft: Dispatch<SetStateAction<string | null>>;
  hasChanges: boolean;
}

export function WorkspaceProfileForm({
  handleSaveProfile,
  principal,
  organization,
  roles,
  saveError,
  orgName,
  setSaveError,
  setOrgNameDraft,
  isOrgAdmin,
  saving,
  INPUT_CLASS,
  principalName,
  setPrincipalNameDraft,
  hasChanges,
}: WorkspaceProfileFormProps) {
  return (
    <form
      onSubmit={(event) => void handleSaveProfile(event)}
      className="af-island space-y-4 p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-dashed border-[var(--border-subtle-strong)] pb-4">
        <div className="flex min-w-0 items-center gap-3">
          <Avatar initials={principal.initials} size="md" />
          <div className="min-w-0">
            <h2 className="text-xs font-semibold text-zinc-100">Account &amp; Workspace</h2>
            <p className="mt-0.5 truncate text-[0.75rem] text-zinc-400">
              Identity and permissions within {organization.name}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {roles.map((role) => (
            <span
              key={role}
              className="rounded-full border border-[var(--border-input)] bg-[#18181f] px-2.5 py-0.5 font-mono text-[0.6875rem] text-zinc-300"
            >
              {role}
            </span>
          ))}
        </div>
      </div>

      {saveError && (
        <InlineAlert tone="danger" title="Could not save profile">
          {saveError}
        </InlineAlert>
      )}

      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
        <label className="block space-y-1.5">
          <span className="text-[0.75rem] font-medium text-zinc-400">Organization Name</span>
          <input
            value={orgName}
            onChange={(e) => {
              setSaveError(null);
              setOrgNameDraft(e.target.value);
            }}
            disabled={!isOrgAdmin || saving}
            className={INPUT_CLASS}
          />
          {!isOrgAdmin && (
            <span className="block text-[0.6875rem] text-zinc-400">
              Only org_admin can rename the organization.
            </span>
          )}
        </label>
        <label className="block space-y-1.5">
          <span className="text-[0.75rem] font-medium text-zinc-400">Display Name</span>
          <input
            value={principalName}
            onChange={(e) => {
              setSaveError(null);
              setPrincipalNameDraft(e.target.value);
            }}
            disabled={saving}
            className={INPUT_CLASS}
          />
        </label>
      </div>

      <div className="flex justify-end border-t border-dashed border-[var(--border-subtle-strong)] pt-3">
        <Button type="submit" variant="primary" disabled={saving || !hasChanges}>
          <Save className="h-3.5 w-3.5" />
          {saving ? 'Saving…' : 'Save profile'}
        </Button>
      </div>
    </form>
  );
}
