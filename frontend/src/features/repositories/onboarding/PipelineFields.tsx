import { CODE_TEXTAREA_CLASS } from '@/features/repositories/onboarding/formClasses';
import {
  FileCode2
} from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';

interface PipelineFieldsProps {
  isEditMode: boolean;
  yamlTouched: boolean;
  resetStarterTemplate: () => void;
  pipelineYaml: string;
  setYamlTouched: Dispatch<SetStateAction<boolean>>;
  setPipelineYaml: Dispatch<SetStateAction<string>>;
}

export function PipelineFields({
  isEditMode,
  yamlTouched,
  resetStarterTemplate,
  pipelineYaml,
  setYamlTouched,
  setPipelineYaml,
}: PipelineFieldsProps) {
  return (
    <section className="af-subcard space-y-2.5 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-zinc-100">
          <FileCode2 className="h-3.5 w-3.5 text-zinc-400" />
          <span>2. Build &amp; Run Pipeline (`pipeline.yaml`)</span>
        </div>

        {!isEditMode && yamlTouched && (
          <button
            type="button"
            onClick={resetStarterTemplate}
            className="font-mono text-[0.6875rem] text-zinc-400 underline hover:text-zinc-200"
          >
            Reset template
          </button>
        )}
      </div>

      <textarea
        aria-label="Pipeline YAML configuration"
        rows={13}
        spellCheck={false}
        value={pipelineYaml}
        onChange={(e) => {
          setYamlTouched(true);
          setPipelineYaml(e.target.value);
        }}
        className={CODE_TEXTAREA_CLASS}
      />
    </section>
  );
}
