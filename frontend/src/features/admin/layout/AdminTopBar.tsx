import { Button } from '@/shared/ui/Button';
import {
  ArrowLeft,
  LogOut
} from 'lucide-react';
import logoUrl from "../../../assets/Logo.png";

interface AdminTopBarProps {
  onExitAdmin: () => void;
  signOut: () => Promise<void>;
}

export function AdminTopBar({ onExitAdmin, signOut }: AdminTopBarProps) {
  return (
    <header className="sticky top-0 z-20 px-4 pt-3 pb-2 lg:px-6">
      <div className="mx-auto flex max-w-[1240px] items-center justify-between gap-3">
        <div className="inline-flex h-10 min-w-0 items-center gap-2.5 rounded-full border border-[#26262e] bg-[#121217]/92 px-4 text-xs shadow-[0_10px_26px_rgba(0,0,0,0.42)] backdrop-blur-md">
          <img src={logoUrl} alt="AntFlow" className="h-5 w-5 shrink-0 object-contain" />
          <span className="font-semibold text-zinc-100">AntFlow</span>
          <span className="text-zinc-400">·</span>
          <span className="truncate text-zinc-400">Admin Portal</span>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <Button variant="secondary" size="sm" onClick={onExitAdmin}>
            <ArrowLeft className="h-3.5 w-3.5" />
            Workspace
          </Button>
          <Button variant="ghost" size="sm" onClick={() => void signOut()}>
            <LogOut className="h-3.5 w-3.5" />
            Sign out
          </Button>
        </div>
      </div>
    </header>
  );
}
