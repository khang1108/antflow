export function openRepoOnboarding() {
  window.dispatchEvent(new CustomEvent('antflow:open-repo-onboarding'));
}
