
const VALID_SLUG_RE = /^[a-z0-9-]+$/;

export function isValidTargetSlug(slug: string): boolean {
  const trimmed = slug.trim();
  return trimmed.length > 0 && trimmed.length <= 120 && VALID_SLUG_RE.test(trimmed);
}

export function deriveSlugFromGitUrl(repoUrl: string): string {
  const trimmed = repoUrl.trim();
  if(!trimmed) return '';

  let pathSegment: string;
  try {
    if(/^https?:\/\//i.test(trimmed)) {
      const parsed = new URL(trimmed);
      const parts = parsed.pathname.split('/').filter(Boolean);
      pathSegment = parts[parts.length - 1] ?? '';
    } else if(trimmed.includes(':') && !trimmed.includes('://')) {
      const afterColon = trimmed.split(':').slice(1).join(':');
      const parts = afterColon.split('/').filter(Boolean);
      pathSegment = parts[parts.length - 1] ?? '';
    } else {
      const parts = trimmed.split('/').filter(Boolean);
      pathSegment = parts[parts.length - 1] ?? '';
    }
  } catch {
    const parts = trimmed.split('/').filter(Boolean);
    pathSegment = parts[parts.length - 1] ?? '';
  }

  return pathSegment
    .replace(/\.git$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120);
}

export function deriveDisplayNameFromSlug(slug: string): string {
  const cleaned = slug.trim().replace(/[-_]+/g, ' ').trim();
  if(!cleaned) return '';
  return cleaned
    .split(/\s+/)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

export function deriveGithubRepoFromUrl(repoUrl: string): string | undefined {
  const trimmed = repoUrl.trim();
  if(!trimmed) return undefined;

  const httpsMatch = /^https?:\/\/github\.com\/([^/\s]+)\/([^/\s#?]+?)(?:\.git)?\/?$/i.exec(
    trimmed,
  );
  if(httpsMatch?.[1] && httpsMatch[2]) {
    return `${httpsMatch[1]}/${httpsMatch[2]}`;
  }

  const sshMatch = /^git@github\.com:([^/\s]+)\/([^/\s]+?)(?:\.git)?$/i.exec(trimmed);
  if(sshMatch?.[1] && sshMatch[2]) {
    return `${sshMatch[1]}/${sshMatch[2]}`;
  }

  return undefined;
}
