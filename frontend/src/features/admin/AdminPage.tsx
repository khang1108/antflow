import {
  type BedrockInferenceProfileDto,
  type GitHubAuthorizedRepoDto,
  type GitHubIntegrationStatusDto,
  type LlmProviderTypeDto,
  type PublicLlmProviderDto,
  type TestLlmConnectionResponseDto
} from '@/shared/api/integrationsApi';
import { type RuntimeStatusDto } from '@/shared/api/securityApi';
import { Toast } from '@/shared/ui/Toast';
import { useAppStore } from '@/store/useAppStore';
import { useState } from 'react';
import { AdminGithubConnection } from "./github/AdminGithubConnection";
import { createGithubActions } from "./github/createGithubActions";
import { AdminAccessDenied } from "./layout/AdminAccessDenied";
import { AdminPageHeader } from "./layout/AdminPageHeader";
import { AdminSectionTabs } from "./layout/AdminSectionTabs";
import { AdminSummaryStrip } from "./layout/AdminSummaryStrip";
import { AdminTopBar } from "./layout/AdminTopBar";
import { createLlmProviderActions } from "./providers/createLlmProviderActions";
import { createLlmProviderSubmission } from "./providers/createLlmProviderSubmission";
import { LlmProvidersSection } from "./providers/LlmProvidersSection";
import { parseLlmModels } from './providers/parseLlmModels';
import { useLlmProviderForm } from "./providers/useLlmProviderForm";
import { AdminRuntimeStatus } from "./runtime/AdminRuntimeStatus";
import { useAdminIntegrationStatus } from "./runtime/useAdminIntegrationStatus";

interface AdminPageProps {
  onExitAdmin: () => void;
}

const INPUT_CLASS = 'af-capsule-input w-full';

type AdminSection = 'all' | 'runtime' | 'providers' | 'github';

export function AdminPage({ onExitAdmin }: AdminPageProps) {
  const authSession = useAppStore((s) => s.authSession);
  const signOut = useAppStore((s) => s.signOut);
  const showToast = useAppStore((s) => s.showToast);
  const isOrgAdmin = (authSession?.principal.roles ?? []).includes('org_admin');
  const [adminTab, setAdminTab] = useState<'runtime' | 'llm' | 'github'>('runtime');

  const [llmProviders, setLlmProviders] = useState<PublicLlmProviderDto[]>([]);
  const [curatedModels, setCuratedModels] = useState<Record<LlmProviderTypeDto, string[]> | null>(null);
  const [bedrockProfiles, setBedrockProfiles] = useState<Record<string, BedrockInferenceProfileDto[]>>({});
  const [llmError, setLlmError] = useState<string | null>(null);
  const providerForm = useLlmProviderForm();
  const [llmTestResults, setLlmTestResults] = useState<Record<string, TestLlmConnectionResponseDto>>({});
  const [testingProviderId, setTestingProviderId] = useState<string | null>(null);
  const [editingModelsFor, setEditingModelsFor] = useState<string | null>(null);
  const [testModelFor, setTestModelFor] = useState<Record<string, string>>({});
  const [rotatingKeyFor, setRotatingKeyFor] = useState<string | null>(null);
  const [rotatedKeyValue, setRotatedKeyValue] = useState('');
  const [rotatingKeySaving, setRotatingKeySaving] = useState(false);

  const [githubStatus, setGithubStatus] = useState<GitHubIntegrationStatusDto | null>(null);
  const [githubRepos, setGithubRepos] = useState<GitHubAuthorizedRepoDto[] | null>(null);
  const [githubBusy, setGithubBusy] = useState(false);
  const [githubError, setGithubError] = useState<string | null>(null);
  const [runtimeStatus, setRuntimeStatus] = useState<RuntimeStatusDto | null>(null);
  const [activeSection, setActiveSection] = useState<AdminSection>('all');

  useAdminIntegrationStatus(isOrgAdmin, setLlmProviders, setCuratedModels, setBedrockProfiles, setGithubStatus, setRuntimeStatus);

  const topBar = (
    <AdminTopBar onExitAdmin={onExitAdmin} signOut={signOut} />
  );

  if (!isOrgAdmin) {
    return (
      <AdminAccessDenied
        topBar={topBar}
        authSession={authSession}
      />
    );
  }

  const regionProfiles = bedrockProfiles[providerForm.llmAwsRegion.trim()] ?? [];
  const curatedModelsForType = curatedModels?.[providerForm.llmProviderType] ?? [];

  const parsedLlmModels = parseLlmModels(providerForm.llmModelsText);

  const { handleAddLlmProvider } = createLlmProviderSubmission(
    setLlmError,
    providerForm.setLlmSaving,
    parsedLlmModels,
    providerForm.llmProviderType,
    regionProfiles,
    providerForm.llmDisplayName,
    providerForm.llmBaseUrl,
    providerForm.llmAwsRegion,
    providerForm.llmApiKey,
    providerForm.llmIsDefault,
    providerForm.setLlmApiKey,
    providerForm.setLlmDisplayName,
    providerForm.setLlmBaseUrl,
    providerForm.setLlmModelsText,
    providerForm.setShowLlmForm,
    setLlmProviders,
    setCuratedModels,
    setBedrockProfiles,
    showToast,
  );

  const { handleSetDefaultLlmProvider, handleDeleteLlmProvider, handleRotateLlmKey, handleTestLlmProvider } = createLlmProviderActions(
    setLlmError,
    setTestingProviderId,
    testModelFor,
    setLlmTestResults,
    rotatedKeyValue,
    setRotatingKeySaving,
    setLlmProviders,
    setRotatedKeyValue,
    setRotatingKeyFor,
    showToast,
  );

  const { handleLoadGitHubRepos, handleAuthorizeGitHub, handleDisconnectGitHub } = createGithubActions(setGithubError, setGithubBusy, setGithubRepos, setGithubStatus, showToast);

  const totalAllowedModels = llmProviders.reduce(
    (sum, p) => sum + p.allowedModels.length,
    0,
  );
  const showRuntime = activeSection === 'all' || activeSection === 'runtime';
  const showProviders = activeSection === 'all' || activeSection === 'providers';
  const showGithub = activeSection === 'all' || activeSection === 'github';

  return (
    <div className="af-spatial-canvas min-h-screen text-zinc-100">
      {topBar}

      <main className="mx-auto max-w-[1240px] space-y-5 px-4 pt-3 pb-10 lg:px-6">
        <AdminPageHeader authSession={authSession} activeSection={activeSection} setActiveSection={setActiveSection} />

        {/* Admin Summary Strip Island */}
        <AdminSummaryStrip
          llmProviders={llmProviders}
          totalAllowedModels={totalAllowedModels}
          githubStatus={githubStatus}
          runtimeStatus={runtimeStatus}
        />

        <AdminSectionTabs adminTab={adminTab} setAdminTab={setAdminTab} />

        {/* Secret-blind Runtime Subsystems & Notification Channels */}
        {showRuntime && adminTab === 'runtime' && (
          <AdminRuntimeStatus runtimeStatus={runtimeStatus} />
        )}

        {/* Organization AI Model Providers */}
        {showProviders && adminTab === 'llm' && (
          <LlmProvidersSection
            form={providerForm}
            llmError={llmError}
            handleAddLlmProvider={handleAddLlmProvider}
            INPUT_CLASS={INPUT_CLASS}
            regionProfiles={regionProfiles}
            curatedModelsForType={curatedModelsForType}
            parsedLlmModels={parsedLlmModels}
            llmProviders={llmProviders}
            llmTestResults={llmTestResults}
            testingProviderId={testingProviderId}
            setRotatedKeyValue={setRotatedKeyValue}
            setRotatingKeyFor={setRotatingKeyFor}
            rotatingKeyFor={rotatingKeyFor}
            setEditingModelsFor={setEditingModelsFor}
            editingModelsFor={editingModelsFor}
            handleSetDefaultLlmProvider={handleSetDefaultLlmProvider}
            handleDeleteLlmProvider={handleDeleteLlmProvider}
            handleRotateLlmKey={handleRotateLlmKey}
            rotatedKeyValue={rotatedKeyValue}
            rotatingKeySaving={rotatingKeySaving}
            setLlmProviders={setLlmProviders}
            testModelFor={testModelFor}
            setTestModelFor={setTestModelFor}
            handleTestLlmProvider={handleTestLlmProvider}
          />
        )}

        {/* Organization GitHub Connection */}
        {showGithub && adminTab === 'github' && (
          <AdminGithubConnection
            githubStatus={githubStatus}
            githubError={githubError}
            githubBusy={githubBusy}
            handleLoadGitHubRepos={handleLoadGitHubRepos}
            handleAuthorizeGitHub={handleAuthorizeGitHub}
            handleDisconnectGitHub={handleDisconnectGitHub}
            githubRepos={githubRepos}
          />
        )}
      </main>

      <Toast />
    </div>
  );
}
