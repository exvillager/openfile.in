import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import type { LinkItem } from "types/types";
import { formatDistanceToNow, isBefore } from "date-fns";
import AlertMenu from "./alert-menu";
import { useBulkDeleteLinks, useDeleteLink } from "~/service/api";
import { getCryptoSecret } from "~/utils/crypto-store";
import { toast } from "sonner";
import {
  Copy,
  ExternalLink,
  Pencil,
  QrCode,
  RefreshCw,
  Link2,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { NBCard, nbButtonClass } from "./ui/neobrutal";
import { QrModal } from "./qr-modal";
import { EditLinkModal } from "./edit-link-modal";

function UserLinks({ links, handleRefresh }: { links: LinkItem[]; handleRefresh: () => void }) {
  const [spinning, setSpinning] = useState<boolean>(false);
  const [secretsMap, setSecretsMap] = useState<Record<string, { key: string; iv: string }>>({});
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [qrTarget, setQrTarget] = useState<{ url: string | null; title: string } | null>(null);
  const [editTarget, setEditTarget] = useState<LinkItem | null>(null);

  const navigate = useNavigate();

  const handleCopyLink = (linkToCopy: string) => {
    navigator.clipboard.writeText(linkToCopy);
    toast("Copied to clipboard");
  };

  const route = (linkId: string, token: string, secret: { key: string; iv: string }) => {
    navigate(`/dashboard/link/${linkId}?token=${token}#key=${secret?.key}&iv=${secret?.iv}`);
  };

  const { mutateAsync: deleteLink } = useDeleteLink();
  const handleLinkDelete = async (id: string) => {
    await deleteLink(id);
    toast("Link deleted");
    handleRefresh();
  };

  const { mutateAsync: bulkDeleteLinks, isPending: bulkDeleting } = useBulkDeleteLinks();

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const allSelected = links.length > 0 && selectedIds.size === links.length;
  const someSelected = selectedIds.size > 0 && !allSelected;

  const toggleSelectAll = () => {
    setSelectedIds((prev) =>
      prev.size === links.length ? new Set() : new Set(links.map((l) => l.id)),
    );
  };

  const clearSelection = () => setSelectedIds(new Set());

  const handleBulkDelete = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    try {
      await bulkDeleteLinks(ids);
      toast(`${ids.length} link${ids.length > 1 ? "s" : ""} deleted`);
      clearSelection();
      handleRefresh();
    } catch (error: any) {
      toast("Failed to delete links");
      console.error("Bulk delete failed", error?.message);
    }
  };

  // prune selection to links currently visible (e.g. after page change / refresh)
  useEffect(() => {
    setSelectedIds((prev) => {
      const visible = new Set(links.map((l) => l.id));
      const next = new Set(Array.from(prev).filter((id) => visible.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [links]);

  const handleRefreshLink = async () => {
    setSpinning(true);
    try {
      handleRefresh();
    } catch (error: any) {
      console.error("Refresh failed", error?.message);
    } finally {
      setTimeout(() => setSpinning(false), 300);
    }
  };

  useEffect(() => {
    const loadSecrets = async () => {
      const newSecrets: Record<string, { key: string; iv: string }> = {};
      for (const link of links) {
        const secret = await getCryptoSecret(link.token);
        if (secret) newSecrets[link.token] = secret;
      }
      setSecretsMap(newSecrets);
    };
    loadSecrets();
  }, []);

  if (links.length === 0) {
    return (
      <NBCard
        color="white"
        shadow="sm"
        className="flex flex-col items-center justify-center py-20 text-center"
      >
        <div className="w-11 h-11 rounded-xl bg-[#FFF8E7] border border-[#111111] flex items-center justify-center mb-4">
          <Link2 size={18} />
        </div>
        <p className="text-black font-bold mb-1">No links yet</p>
        <p className="text-black/60 text-sm mb-6">
          Create your first secure upload link to get started.
        </p>
        <button
          onClick={() => navigate("/dashboard")}
          className={nbButtonClass({ color: "yellow", size: "sm", className: "gap-2" })}
        >
          <Plus size={14} />
          Create Link
        </button>
      </NBCard>
    );
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-sm font-bold text-black">Your Links</h2>
        <div className="flex items-center gap-2">
          {selectedIds.size > 0 && (
            <>
              <button
                onClick={clearSelection}
                className="flex items-center gap-1 text-xs font-semibold text-black/60 hover:text-black transition-colors px-2 py-1 rounded-lg hover:bg-white border border-transparent hover:border-[#111111]"
              >
                <X size={12} />
                Clear ({selectedIds.size})
              </button>
              <AlertMenu
                title="Delete selected links"
                description={`Are you sure? ${selectedIds.size} link${
                  selectedIds.size > 1 ? "s" : ""
                } and all associated access will be permanently removed.`}
                onConfirm={handleBulkDelete}
                trigger={
                  <button
                    disabled={bulkDeleting}
                    className={nbButtonClass({
                      color: "pink",
                      size: "sm",
                      className: "gap-1.5 disabled:opacity-60",
                    })}
                  >
                    <Trash2 size={13} />
                    Delete selected
                  </button>
                }
              />
            </>
          )}
          <button
            onClick={handleRefreshLink}
            className="flex items-center gap-1.5 text-xs font-semibold text-black/60 hover:text-black transition-colors px-2 py-1 rounded-lg hover:bg-white border border-transparent hover:border-[#111111]"
          >
            <RefreshCw
              size={12}
              className={`transition-transform duration-500 ${spinning ? "animate-spin" : ""}`}
            />
            Refresh
          </button>
        </div>
      </div>

      <NBCard color="white" shadow="sm" className="overflow-hidden overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="border-b-[1.5px] border-[#111111] bg-[#FFF8E7]/70">
              <th className="px-4 py-3 text-left w-10">
                <input
                  type="checkbox"
                  aria-label="Select all links"
                  checked={allSelected}
                  ref={(el) => {
                    if (el) el.indeterminate = someSelected;
                  }}
                  onChange={toggleSelectAll}
                  className="w-4 h-4 accent-[#FFD400] cursor-pointer"
                />
              </th>
              <th className="px-4 py-3 text-left text-xs font-semibold text-black/60 uppercase tracking-wide">
                Link
              </th>
              <th className="px-4 py-3 text-left text-xs font-semibold text-black/60 uppercase tracking-wide">
                Uploads
              </th>
              <th className="px-4 py-3 text-left text-xs font-semibold text-black/60 uppercase tracking-wide hidden sm:table-cell">
                Expires
              </th>
              <th className="px-4 py-3 text-right text-xs font-semibold text-black/60 uppercase tracking-wide">
                Actions
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-black/10">
            {links.map((link: LinkItem) => {
              const secret = secretsMap[link.token];
              const fullLink = `${import.meta.env.VITE_UPLOAD_URL}?token=${link.token}#key=${secret?.key}&iv=${secret?.iv}`;
              const isExpired = link.expiresAt && isBefore(new Date(link.expiresAt), new Date());
              const expiryText = link.expiresAt
                ? isExpired
                  ? `Expired ${formatDistanceToNow(new Date(link.expiresAt))} ago`
                  : `in ${formatDistanceToNow(new Date(link.expiresAt))}`
                : "Never";

              const isSelected = selectedIds.has(link.id);

              return (
                <tr
                  key={link.id}
                  className={`transition-colors ${isSelected ? "bg-[#FFF8E7]" : "hover:bg-[#FFF8E7]"}`}
                >
                  <td className="px-4 py-3.5">
                    <input
                      type="checkbox"
                      aria-label={`Select ${link.name || `link ${link.id}`}`}
                      checked={isSelected}
                      onChange={() => toggleSelect(link.id)}
                      className="w-4 h-4 accent-[#FFD400] border-2 border-black cursor-pointer"
                    />
                  </td>
                  <td className="px-4 py-3.5">
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => route(link.id, link.token, secret)}
                        className="text-sm text-black hover:text-black/70 transition-colors font-bold truncate max-w-[160px] sm:max-w-[240px] text-left"
                        title={link.name || fullLink}
                      >
                        {link.name || `Link #${link.id}`}
                      </button>
                      <div className="flex items-center gap-1 flex-shrink-0">
                        <button
                          onClick={() =>
                            setQrTarget({
                              url: secret?.key && secret?.iv ? fullLink : null,
                              title: link.name || `Link #${link.id.slice(0, 8)}`,
                            })
                          }
                          className="p-1 rounded text-black/50 hover:text-black transition-colors"
                          title="QR code"
                        >
                          <QrCode size={12} />
                        </button>
                        <button
                          onClick={() => handleCopyLink(fullLink)}
                          className="p-1 rounded text-black/50 hover:text-black transition-colors"
                          title="Copy link"
                        >
                          <Copy size={12} />
                        </button>
                        <Link
                          to={fullLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="p-1 rounded text-black/50 hover:text-black transition-colors"
                          title="Open link"
                        >
                          <ExternalLink size={12} />
                        </Link>
                      </div>
                    </div>
                  </td>

                  <td className="px-4 py-3.5">
                    <div className="flex items-center gap-2">
                      <span className="text-sm text-black font-bold">{link.uploadCount}</span>
                      <span className="text-black/50 text-xs font-bold">
                        / {link.maxUploads === 0 ? "∞" : link.maxUploads}
                      </span>
                      {link.maxUploads > 0 && (
                        <div className="hidden sm:block w-16 h-2 bg-white border border-black/30 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-[#FFD400] rounded-full transition-all"
                            style={{
                              width: `${Math.min(100, (link.uploadCount / link.maxUploads) * 100)}%`,
                            }}
                          />
                        </div>
                      )}
                    </div>
                  </td>

                  <td className="px-4 py-3.5 hidden sm:table-cell">
                    <span
                      className={`text-xs font-bold ${
                        isExpired
                          ? "text-red-600"
                          : link.expiresAt
                            ? "text-black/70"
                            : "text-black/40"
                      }`}
                    >
                      {expiryText}
                    </span>
                  </td>

                  <td className="px-4 py-3.5 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        onClick={() => setEditTarget(link)}
                        className="p-1.5 rounded-md border border-[#111111]/80 bg-white hover:bg-[#FFF8E7] transition-colors"
                        title="Edit link"
                      >
                        <Pencil size={13} className="text-black" />
                      </button>
                      <AlertMenu
                        onConfirm={() => handleLinkDelete(link.id)}
                        trigger={
                          <button className="p-1.5 rounded-md border border-[#111111]/80 bg-white hover:bg-red-50 transition-colors">
                            <Trash2 size={13} className="text-red-600" />
                          </button>
                        }
                      />
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </NBCard>

      <QrModal
        open={!!qrTarget}
        url={qrTarget?.url ?? null}
        title={qrTarget?.title ?? "Upload Link"}
        onClose={() => setQrTarget(null)}
      />

      <EditLinkModal
        open={!!editTarget}
        link={editTarget}
        onClose={() => setEditTarget(null)}
        onSaved={handleRefresh}
      />
    </div>
  );
}

export default React.memo(UserLinks);
