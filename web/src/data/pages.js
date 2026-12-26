import {
  LayoutDashboard,
  Gamepad2,
  Video,
  BrainCircuit,
  Radar,
  BatteryCharging,
  Cog,
  HeartPulse,
  Bell,
  SlidersHorizontal,
  Map,
  ScrollText,
  BarChart3,
  Cpu,
  Wifi,
  Settings,
  ShieldCheck,
  Info,
  Flag,
} from 'lucide-react';

/**
 * Exact 19 navigation pages in requested order for Phase 3 layout.
 */
export const PAGES = [
  { id: 'overview', title: 'Overview', icon: LayoutDashboard },
  { id: 'robot-control', title: 'Robot Control', icon: Gamepad2 },
  { id: 'live-surveillance', title: 'Live Surveillance', icon: Video },
  { id: 'ai-intelligence', title: 'AI Intelligence', icon: BrainCircuit },
  { id: 'sensor-monitoring', title: 'Sensor Monitoring', icon: Radar },
  { id: 'battery-power', title: 'Battery & Power', icon: BatteryCharging },
  { id: 'motor-management', title: 'Motor Management', icon: Cog },
  { id: 'system-health', title: 'System Health', icon: HeartPulse },
  { id: 'alerts', title: 'Alerts', icon: Bell },
  { id: 'operating-modes', title: 'Operating Modes', icon: SlidersHorizontal },
  { id: 'map-navigation', title: 'Map & Navigation', icon: Map },
  { id: 'logs-history', title: 'Logs & History', icon: ScrollText },
  { id: 'analytics-reports', title: 'Analytics & Reports', icon: BarChart3 },
  { id: 'device-management', title: 'Device Management', icon: Cpu },
  { id: 'network', title: 'Network', icon: Wifi },
  { id: 'settings', title: 'Settings', icon: Settings },
  { id: 'security-users', title: 'Security & Users', icon: ShieldCheck },
  { id: 'about', title: 'About', icon: Info },
  { id: 'mission-sessions', title: 'Mission Sessions', icon: Flag },
];

export const DEFAULT_PAGE_ID = 'overview';

export function getPageById(id) {
  return PAGES.find((page) => page.id === id) || PAGES[0];
}
