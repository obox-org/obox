import {
  Activity,
  AppWindow,
  Blocks,
  Braces,
  Calendar,
  CheckSquare,
  Clock,
  Code2,
  Compass,
  Cpu,
  Database,
  FileCode2,
  FileText,
  FolderKanban,
  Globe,
  Hash,
  Image,
  KeyRound,
  Layers,
  LayoutGrid,
  Link,
  Mail,
  Monitor,
  Network,
  Palette,
  Puzzle,
  Regex,
  Search,
  Server,
  Settings,
  ShieldCheck,
  Sparkles,
  Terminal,
  Timer,
  Wrench,
  Zap,
  type LucideProps,
} from 'lucide-react';
import type { ComponentType } from 'react';

const ICON_MAP: Record<string, ComponentType<LucideProps>> = {
  LayoutGrid,
  Blocks,
  Settings,
  Braces,
  Regex,
  KeyRound,
  Clock,
  Palette,
  Timer,
  Globe,
  Terminal,
  Wrench,
  Cpu,
  Database,
  Layers,
  Puzzle,
  AppWindow,
  Hash,
  FileCode2,
  FileText,
  Code2,
  ShieldCheck,
  Activity,
  FolderKanban,
  Sparkles,
  Zap,
  Search,
  Server,
  Network,
  Image,
  Link,
  Mail,
  Calendar,
  CheckSquare,
  Compass,
  Monitor,
};

/**
 * Renders an extension icon strictly from local assets without remote network access:
 * - Bundled Lucide icon name (e.g. "Sparkles", "Terminal", "Braces")
 * - Local image path or inline data URL (e.g. "data:image/svg+xml,...", "./icon.png", "/assets/...", "obox-asset://...")
 * - Plain emoji / short glyph string (e.g. "🚀")
 */
function isLocalImageIcon(name: string): boolean {
  if (/^https?:\/\//i.test(name) || name.startsWith('//')) {
    return false;
  }
  return (
    name.startsWith('data:image/') ||
    name.startsWith('obox-asset://') ||
    name.startsWith('./') ||
    name.startsWith('../') ||
    name.startsWith('/')
  );
}

export function WorkbenchIcon({
  name,
  className = 'w-5 h-5',
  strokeWidth = 1.75,
}: {
  name: string;
  className?: string;
  strokeWidth?: number;
}) {
  if (isLocalImageIcon(name)) {
    return <img src={name} alt="" className={`${className} object-contain`} aria-hidden="true" />;
  }
  const Icon = ICON_MAP[name];
  if (Icon) {
    return <Icon className={className} strokeWidth={strokeWidth} aria-hidden="true" />;
  }
  // Allow emoji or 1-2 char custom glyph icons directly from manifest.json
  if (name && name.length <= 4 && !/^[a-zA-Z0-9]+$/.test(name)) {
    return (
      <span className={`${className} inline-flex items-center justify-center text-sm leading-none`} aria-hidden="true">
        {name}
      </span>
    );
  }
  return <Puzzle className={className} strokeWidth={strokeWidth} aria-hidden="true" />;
}
