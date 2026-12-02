import { describe, expect, it } from 'vitest';

interface FileSystem {
  readdirSync(path: URL): string[];
  statSync(path: URL): { isDirectory(): boolean };
  readFileSync(path: URL, encoding: 'utf8'): string;
}

interface NodeProcess {
  getBuiltinModule(name: 'node:fs'): FileSystem;
}

const { process: nodeProcess } = globalThis as unknown as { process: NodeProcess };
const fs = nodeProcess.getBuiltinModule('node:fs');
const frontendRoot = new URL('../../', import.meta.url);
const ignoredDirectories = new Set(['node_modules', 'dist', '.git', '.vite']);

function oversizedFiles(directory: URL, prefix = ''): string[] {
  return fs.readdirSync(directory).flatMap((name) => {
    const path = new URL(name, directory);
    const relativePath = `${prefix}${name}`;
    if (fs.statSync(path).isDirectory()) {
      return ignoredDirectories.has(name)
        ? []
        : oversizedFiles(new URL(`${name}/`, directory), `${relativePath}/`);
    }
    if (!/\.(?:[cm]?[jt]sx?|css)$/.test(name)) return [];
    const source = fs.readFileSync(path, 'utf8');
    const lines = source.split('\n').length - (source.endsWith('\n') ? 1 : 0);
    return lines > 200 ? [`${relativePath}: ${lines} lines`] : [];
  });
}

describe('Frontend module boundaries', () => {
  it('keeps every authored source, stylesheet and test within 200 physical lines', () => {
    expect(oversizedFiles(frontendRoot)).toEqual([]);
  });
});
