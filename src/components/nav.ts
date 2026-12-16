export type NavItem = { href: string; label: string; phase?: number };

// Sections from the product brief (section 2). Items with a phase number are
// placeholders until that phase is built.
export const NAV_ITEMS: NavItem[] = [
  { href: "/", label: "Overview" },
  { href: "/tasks", label: "Today's Tasks" },
  { href: "/jobs", label: "Jobs / Vacancies" },
  { href: "/leads", label: "Incoming Leads" },
  { href: "/candidates", label: "Talent Database" },
  { href: "/follow-ups", label: "Follow-ups", phase: 4 },
  { href: "/interviews", label: "Interviews", phase: 4 },
  { href: "/offers", label: "Offers & Joining", phase: 5 },
  { href: "/communications", label: "Communications", phase: 4 },
  { href: "/analytics", label: "Analytics" },
  { href: "/settings", label: "Settings & Integrations" },
];
