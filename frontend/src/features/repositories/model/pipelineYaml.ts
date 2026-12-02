
export function buildStarterPipelineYaml(serviceName = 'Payment Service'): string {
  const safeName = serviceName.trim() || 'Payment Service';
  return [
    'version: 1',
    'service:',
    `  name: ${JSON.stringify(safeName)}`,
    '  language: auto # auto-detects Node/TS, Python, Go, Java, Rust, PHP, or polyglot repos',
    '',
    'build:',
    '  # Optional custom base image (default includes Node 22 + Python 3):',
    '  # image: antflow-sandbox:latest',
    '  # Optional single command or multi-runtime list (auto-detected from lockfiles if omitted):',
    '  # install:',
    '  #   - npm ci',
    '  #   - pip install -r requirements.txt',
    '  # command: npm run build',
    '',
    'run:',
    '  command: npm run start',
    '  port: 3000',
    '  healthcheck: /healthz',
    '',
    'test:',
    '  command: npm test',
    '',
    '# Optional: route live traffic through AntFlow Shield Gateway (:4330)',
    '# gateway:',
    '#   upstreamUrl: https://your-service.azurecontainerapps.io',
    '',
    'skills:',
    '  - owasp-deep',
    '  - fintech-superapp-tt77',
    '  - anti-scam-patterns',
    '',
  ].join('\n');
}

export function validatePipelineYamlBasic(yamlText: string): string | null {
  const trimmed = yamlText.trim();
  if(!trimmed) {
    return 'Pipeline YAML is required.';
  }
  if(/^\t+| +\t/m.test(yamlText)) {
    return 'Use spaces instead of tabs for YAML indentation.';
  }
  if(!/^service\s*:/m.test(trimmed)) {
    return "Pipeline YAML must include a 'service:' block (service name and optional language: auto).";
  }
  if(!/^run\s*:/m.test(trimmed)) {
    return "Pipeline YAML must include a 'run:' block (command, optional port & healthcheck).";
  }
  if(!/^test\s*:/m.test(trimmed)) {
    return "Pipeline YAML must include a 'test:' block (command).";
  }
  return null;
}
