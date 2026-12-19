import {
  ChartColumn,
  Briefcase,
  CalendarClock,
  SquareCheckBig,
  Handshake,
  Inbox,
  LayoutDashboard,
  MessagesSquare,
  Repeat,
  Settings,
  ShieldCheck,
  Users,
  type LucideIcon,
} from "lucide-react";

export type NavItem = { href: string; label: string; icon: LucideIcon; phase?: number; badge?: "tasks" | "leads" | "approvals" | "followUps" | "interviews" };
export type NavGroup = { label: string; items: NavItem[] };

// Sections from the product brief (section 2). Items with a phase number are
// placeholders until that phase is built.
export const NAV_GROUPS: NavGroup[] = [
  {
    label: "Workspace",
    items: [
      { href: "/", label: "Overview", icon: LayoutDashboard },
      { href: "/tasks", label: "Today's Tasks", icon: SquareCheckBig, badge: "tasks" },
      { href: "/approvals", label: "Approvals", icon: ShieldCheck, badge: "approvals" },
    ],
  },
  {
    label: "Hiring",
    items: [
      { href: "/jobs", label: "Jobs / Vacancies", icon: Briefcase },
      { href: "/leads", label: "Incoming Leads", icon: Inbox, badge: "leads" },
      { href: "/candidates", label: "Talent Database", icon: Users },
      { href: "/follow-ups", label: "Follow-ups", icon: Repeat, badge: "followUps" },
      { href: "/interviews", label: "Interviews", icon: CalendarClock, badge: "interviews" },
      { href: "/offers", label: "Offers & Joining", icon: Handshake, phase: 5 },
      { href: "/communications", label: "Communications", icon: MessagesSquare },
    ],
  },
  {
    label: "Insights",
    items: [
      { href: "/analytics", label: "Analytics", icon: ChartColumn },
      { href: "/settings", label: "Settings & Integrations", icon: Settings },
    ],
  },
];

export const NAV_ITEMS: NavItem[] = NAV_GROUPS.flatMap((g) => g.items);
