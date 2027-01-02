import {
  LayoutDashboard,
  Gamepad2,
  Video,
  Film,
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
 * Grouped navigation sections: Drive, Monitor, Camera and AI, Records, System.
 * Keeps all 19 page IDs intact for routing and permissions.
 */
export const NAV_GROUPS = [
  {
    id: 'drive',
    label: 'Drive',
    pages: [
      { id: 'overview', title: 'Overview', icon: LayoutDashboard },
      { id: 'robot-control', title: 'Robot Control', icon: Gamepad2 },
      { id: 'operating-modes', title: 'Operating Modes', icon: SlidersHorizontal },
      { id: 'map-navigation', title: 'Map & Navigation', icon: Map },
    ],
  },
  {
    id: 'monitor',
    label: 'Monitor',
    pages: [
      { id: 'sensor-monitoring', title: 'Sensor Monitoring', icon: Radar },
      { id: 'battery-power', title: 'Battery & Power', icon: BatteryCharging },
      { id: 'motor-management', title: 'Motor Management', icon: Cog },
      { id: 'system-health', title: 'System Health', icon: HeartPulse },
      { id: 'network', title: 'Network', icon: Wifi },
    ],
  },
  {
    id: 'camera-ai',
    label: 'Camera and AI',
    pages: [
      { id: 'live-surveillance', title: 'Live Surveillance', icon: Video },
      { id: 'video-clips', title: 'Video Clips', icon: Film },
      { id: 'ai-intelligence', title: 'AI Intelligence', icon: BrainCircuit },
    ],
  },
  {
    id: 'records',
    label: 'Records',
    pages: [
      { id: 'alerts', title: 'Alerts', icon: Bell },
      { id: 'mission-sessions', title: 'Mission Sessions', icon: Flag },
      { id: 'logs-history', title: 'Logs & History', icon: ScrollText },
      { id: 'analytics-reports', title: 'Analytics & Reports', icon: BarChart3 },
    ],
  },
  {
    id: 'system',
    label: 'System',
    pages: [
      { id: 'device-management', title: 'Device Management', icon: Cpu },
      { id: 'settings', title: 'Settings', icon: Settings },
      { id: 'security-users', title: 'Security & Users', icon: ShieldCheck },
      { id: 'about', title: 'About', icon: Info },
    ],
  },
];

export const PAGES = NAV_GROUPS.flatMap((group) => group.pages);

export const DEFAULT_PAGE_ID = 'overview';

export function getPageById(id) {
  return PAGES.find((page) => page.id === id) || PAGES[0];
}
