import React from "react";
import type { LinkItem } from "types/types";
import { filesize } from "filesize";
import { Link2, CheckCircle, Upload, HardDrive } from "lucide-react";
import { NBCard } from "./ui/neobrutal";

interface StatCardProps {
  label: string;
  value: React.ReactNode;
  icon: React.ReactNode;
}

function UserStats({
  links,
  storageUsed,
  linkCount,
}: {
  links: LinkItem[];
  storageUsed: number;
  storageUsedLoading: boolean;
  storageUsedError: Error | null;
  linkCount: number;
}) {
  const totalUploads = links.length ? links.reduce((sum, l) => sum + (l.uploadCount || 0), 0) : 0;
  const activeLinks = links
    ? links.filter((link) => {
        if (!link.expiresAt) return true;
        return new Date(link.expiresAt) > new Date();
      }).length
    : 0;

  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
      <StatCard
        label="Total Links"
        value={linkCount ?? 0}
        icon={<Link2 size={15} strokeWidth={2.25} />}
      />
      <StatCard
        label="Active Links"
        value={activeLinks}
        icon={<CheckCircle size={15} strokeWidth={2.25} />}
      />
      <StatCard
        label="Total Uploads"
        value={totalUploads}
        icon={<Upload size={15} strokeWidth={2.25} />}
      />
      <StatCard
        label="Storage Used"
        value={filesize(storageUsed || 0)}
        icon={<HardDrive size={15} strokeWidth={2.25} />}
      />
    </div>
  );
}

const StatCard: React.FC<StatCardProps> = ({ label, value, icon }) => (
  <NBCard color="white" shadow="sm" className="px-4 py-3.5">
    <div className="flex items-center justify-between mb-2.5">
      <p className="text-xs font-semibold text-black/55 tracking-wide">{label}</p>
      <div className="p-1.5 rounded-md border border-[#111111]/80 bg-[#FFF8E7]">{icon}</div>
    </div>
    <p className="text-xl font-bold text-black tracking-tight">{value}</p>
  </NBCard>
);

export default React.memo(UserStats);
