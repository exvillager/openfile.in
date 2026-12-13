import { useEffect, useMemo, useState } from "react";
import { useParams, useSearchParams, useNavigate } from "react-router";
import {
  useBulkDeleteFiles,
  useBulkUpdateFileFilter,
  useUserFilesQuery,
  type WebFileFilterQuery,
  type WebFileSort,
} from "~/service/api";
import type { FileItem } from "types/types";
import { FileCard } from "~/components/file-card";
import AlertMenu from "~/components/alert-menu";
import Spinner from "~/components/spinner";
import { toast } from "sonner";
import {
  ArrowLeft,
  Key,
  AlertTriangle,
  Files,
  Eye,
  EyeOff,
  Star,
  Trash2,
  Search,
  X,
} from "lucide-react";
import { NBCard, nbButtonClass, nbInputClass } from "~/components/ui/neobrutal";

type FilterTab = "all" | "star" | "hidden";

function LinkPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token") ?? "";
  const { id } = useParams();
  const navigate = useNavigate();

  const [key, setKey] = useState("");
  const [iv, setIv] = useState("");
  const [inputValue, setInputValue] = useState("");
  const [showKeyIvInput, setShowKeyIvInput] = useState(false);

  const [filter, setFilter] = useState<FilterTab>("all");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [sort, setSort] = useState<WebFileSort>("newest");
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [search]);

  const limit = 50;
  const serverFilter: WebFileFilterQuery =
    filter === "hidden" ? "HIDE" : filter === "star" ? "STAR" : "VISIBLE";

  const { data, isError, error, isLoading, refetch } = useUserFilesQuery(
    id ?? "",
    token,
    page,
    limit,
    serverFilter,
    sort,
    debouncedSearch,
  );
  const { mutateAsync: bulkUpdateFilter, isPending: isBulkUpdating } = useBulkUpdateFileFilter();
  const { mutateAsync: bulkDeleteFiles, isPending: isBulkDeleting } = useBulkDeleteFiles();

  const files: FileItem[] = useMemo(() => data?.data ?? [], [data?.data]);
  const visibleCount: number = data?.counts?.visible ?? (filter === "all" ? files.length : 0);
  const starredCount: number = data?.counts?.starred ?? (filter === "star" ? files.length : 0);
  const hiddenCount: number = data?.counts?.hidden ?? (filter === "hidden" ? files.length : 0);
  const totalForTab =
    filter === "hidden" ? hiddenCount : filter === "star" ? starredCount : visibleCount;
  const totalPages = Math.max(1, Math.ceil(totalForTab / limit));

  const activeSelectedIds = useMemo(() => {
    const present = new Set(files.map((f) => f.id));
    return new Set(Array.from(selectedIds).filter((fid) => present.has(fid)));
  }, [files, selectedIds]);

  const switchFilter = (next: FilterTab) => {
    setFilter(next);
    setPage(1);
    setSelectedIds(new Set());
  };

  const toggleSelect = (fileId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(fileId)) next.delete(fileId);
      else next.add(fileId);
      return next;
    });
  };

  const allSelected = files.length > 0 && activeSelectedIds.size === files.length;
  const bulkBusy = isBulkUpdating || isBulkDeleting;

  const handleBulkFilter = async (nextFilter: "HIDE" | "STAR" | null) => {
    const fileIds = Array.from(activeSelectedIds);
    if (fileIds.length === 0) return;
    try {
      await bulkUpdateFilter({ linkId: id ?? "", fileIds, filter: nextFilter });
      toast.success(
        nextFilter === "HIDE"
          ? `${fileIds.length} file${fileIds.length > 1 ? "s" : ""} hidden`
          : nextFilter === "STAR"
            ? `${fileIds.length} file${fileIds.length > 1 ? "s" : ""} starred`
            : `${fileIds.length} file${fileIds.length > 1 ? "s" : ""} updated`,
      );
      setSelectedIds(new Set());
      if (files.length === fileIds.length && page > 1) {
        setPage((p) => Math.max(1, p - 1));
      } else {
        refetch();
      }
    } catch (e) {
      console.error("Bulk filter update failed:", e);
      toast.error("Failed to update selected files.");
    }
  };

  const handleBulkDelete = async () => {
    const fileIds = Array.from(activeSelectedIds);
    if (fileIds.length === 0) return;
    try {
      await bulkDeleteFiles({ linkId: id ?? "", fileIds });
      toast.success(`${fileIds.length} file${fileIds.length > 1 ? "s" : ""} deleted`);
      setSelectedIds(new Set());
      if (files.length === fileIds.length && page > 1) {
        setPage((p) => Math.max(1, p - 1));
      } else {
        refetch();
      }
    } catch (e) {
      console.error("Bulk delete files failed:", e);
      toast.error("Failed to delete selected files.");
    }
  };

  useEffect(() => {
    const hashParams = new URLSearchParams(window.location.hash.slice(1));
    const hashKey = hashParams.get("key");
    const hashIv = hashParams.get("iv");
    if (hashKey && hashIv) {
      setKey(hashKey);
      setIv(hashIv);
    }
  }, []);

  if (isLoading)
    return (
      <div className="min-h-screen flex justify-center items-center">
        <Spinner size={28} color="black" />
      </div>
    );

  if (isError)
    return (
      <div className="min-h-screen flex justify-center items-center">
        <div className="text-center">
          <AlertTriangle className="w-10 h-10 text-red-600 mx-auto mb-3" />
          <p className="text-red-600 font-bold">{error.message}</p>
        </div>
      </div>
    );

  const handleKeyIvInput = () => {
    try {
      const parsed = JSON.parse(inputValue.trim());
      if (parsed.key && parsed.iv) {
        setKey(parsed.key);
        setIv(parsed.iv);
        toast.success("Key and IV set successfully!");
        setShowKeyIvInput(false);
        setInputValue("");
      } else {
        toast.error("Key or IV missing in input");
      }
    } catch {
      toast.error("Invalid JSON format. Please ensure the input is valid.");
    }
  };

  const hasAnyFiles = visibleCount > 0 || hiddenCount > 0;

  return (
    <div className="max-w-6xl mx-auto min-h-screen text-black px-4 py-6">
      {/* Back + Key button row */}
      <div className="flex items-center justify-between mb-6">
        <button
          onClick={() => navigate(-1)}
          className="flex items-center gap-1.5 text-sm font-bold text-black/70 hover:text-black transition-colors"
        >
          <ArrowLeft size={16} />
          Back
        </button>
        <button
          onClick={() => setShowKeyIvInput(!showKeyIvInput)}
          className={nbButtonClass({ color: "white", size: "sm", className: "gap-2" })}
        >
          <Key size={14} />
          {showKeyIvInput ? "Cancel" : "Add Backup Key/IV"}
        </button>
      </div>

      {/* Decrypt warning */}
      <NBCard color="yellow" className="flex items-start gap-2.5 p-4 mb-6 max-w-3xl">
        <AlertTriangle size={16} className="flex-shrink-0 mt-0.5" />
        <p className="text-sm text-black font-medium">
          When you click <strong className="font-extrabold">Decrypt</strong>, the file is downloaded
          and decrypted in your browser. This may take time depending on file size. Do not close or
          refresh the tab during decryption.
        </p>
      </NBCard>

      {/* Key/IV input panel */}
      {showKeyIvInput && (
        <NBCard color="white" className="mb-6 p-5">
          <p className="text-sm text-black/70 mb-3 font-bold">
            Paste your backup JSON (with key and iv):
          </p>
          <textarea
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            rows={3}
            className={`${nbInputClass} font-mono resize-none`}
            placeholder={`{"key":"...","iv":"..."}`}
            autoFocus
          />
          <div className="flex gap-2 mt-3">
            <button
              onClick={handleKeyIvInput}
              className={nbButtonClass({ color: "yellow", size: "sm" })}
            >
              Set Key/IV
            </button>
            <button
              onClick={() => setShowKeyIvInput(false)}
              className={nbButtonClass({ color: "white", size: "sm" })}
            >
              Cancel
            </button>
          </div>
        </NBCard>
      )}

      {/* Search + Sort row */}
      {hasAnyFiles && (
        <div className="flex flex-col sm:flex-row gap-3 mb-4">
          <div className="relative flex-1">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-black/50" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search files by name…"
              className={`pl-9 pr-8 ${nbInputClass}`}
            />
            {search && (
              <button
                onClick={() => setSearch("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-black/50 hover:text-black"
                aria-label="Clear search"
              >
                <X size={14} />
              </button>
            )}
          </div>
          <select
            value={sort}
            onChange={(e) => {
              setSort(e.target.value as WebFileSort);
              setPage(1);
            }}
            aria-label="Sort files"
            className={`${nbInputClass} sm:w-48 bg-white font-bold`}
          >
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="name">Name (A–Z)</option>
            <option value="size">Largest first</option>
          </select>
        </div>
      )}

      {/* Filter tabs + bulk selection bar */}
      {hasAnyFiles && (
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div className="flex items-center gap-2">
            <button
              onClick={() => switchFilter("all")}
              className={nbButtonClass({
                color: filter === "all" ? "yellow" : "white",
                size: "sm",
              })}
            >
              All ({visibleCount})
            </button>
            <button
              onClick={() => switchFilter("star")}
              className={nbButtonClass({
                color: filter === "star" ? "yellow" : "white",
                size: "sm",
                className: "gap-1.5",
              })}
            >
              <Star size={13} className="text-amber-500 fill-amber-400" />
              Starred ({starredCount})
            </button>
            <button
              onClick={() => switchFilter("hidden")}
              className={nbButtonClass({
                color: filter === "hidden" ? "yellow" : "white",
                size: "sm",
              })}
            >
              Hidden ({hiddenCount})
            </button>
          </div>

          {files.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() =>
                  setSelectedIds(allSelected ? new Set() : new Set(files.map((f) => f.id)))
                }
                className={nbButtonClass({ color: "white", size: "sm" })}
              >
                {allSelected ? "Clear all" : `Select all (${files.length})`}
              </button>
              {activeSelectedIds.size > 0 && (
                <>
                  {filter !== "hidden" && (
                    <button
                      onClick={() => handleBulkFilter(filter === "star" ? null : "STAR")}
                      disabled={bulkBusy}
                      className={nbButtonClass({
                        color: "white",
                        size: "sm",
                        className: "gap-1.5",
                      })}
                    >
                      <Star size={13} className="text-amber-500 fill-amber-400" />
                      {filter === "star"
                        ? `Unstar (${activeSelectedIds.size})`
                        : `Star (${activeSelectedIds.size})`}
                    </button>
                  )}
                  <button
                    onClick={() => handleBulkFilter(filter === "hidden" ? null : "HIDE")}
                    disabled={bulkBusy}
                    className={nbButtonClass({ color: "yellow", size: "sm", className: "gap-1.5" })}
                  >
                    {filter === "hidden" ? <Eye size={13} /> : <EyeOff size={13} />}
                    {filter === "hidden"
                      ? `Unhide (${activeSelectedIds.size})`
                      : `Hide (${activeSelectedIds.size})`}
                  </button>
                  <AlertMenu
                    title="Delete selected files"
                    description={`Are you sure you want to delete ${activeSelectedIds.size} file${
                      activeSelectedIds.size > 1 ? "s" : ""
                    }? This cannot be undone.`}
                    onConfirm={handleBulkDelete}
                    trigger={
                      <button
                        disabled={bulkBusy}
                        className={nbButtonClass({
                          color: "pink",
                          size: "sm",
                          className: "gap-1.5",
                        })}
                      >
                        <Trash2 size={13} />
                        Delete ({activeSelectedIds.size})
                      </button>
                    }
                  />
                  <button
                    onClick={() => setSelectedIds(new Set())}
                    className={nbButtonClass({ color: "white", size: "sm" })}
                    aria-label="Clear selection"
                  >
                    <X size={13} />
                  </button>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* File grid */}
      {files.length > 0 ? (
        <>
          <div className="max-h-[70vh] overflow-y-auto pr-1">
            <div className="grid gap-4 grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
              {files.map((file: FileItem) => (
                <FileCard
                  key={file.id}
                  file={file}
                  iv={iv}
                  token={token}
                  ivkey={key}
                  linkId={id ?? ""}
                  onDeleted={refetch}
                  selected={activeSelectedIds.has(file.id)}
                  onToggleSelect={() => toggleSelect(file.id)}
                />
              ))}
            </div>
          </div>

          {totalPages > 1 && (
            <div className="mt-6 flex justify-center items-center gap-3">
              <button
                className={nbButtonClass({ color: "white", size: "sm" })}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={page === 1}
              >
                ← Prev
              </button>
              <span className="text-sm text-black/60 font-bold">
                Page {page} of {totalPages}
              </span>
              <button
                className={nbButtonClass({ color: "white", size: "sm" })}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={page >= totalPages}
              >
                Next →
              </button>
            </div>
          )}
        </>
      ) : (
        <NBCard
          color="white"
          className="flex flex-col items-center justify-center py-24 text-center"
        >
          <div className="w-14 h-14 rounded-2xl bg-[#FFF8E7] border-2 border-black flex items-center justify-center mb-4">
            <Files size={22} />
          </div>
          <p className="text-black font-extrabold mb-1">
            {debouncedSearch
              ? `No files match "${debouncedSearch}"`
              : !hasAnyFiles
                ? "No files uploaded yet"
                : filter === "hidden"
                  ? "No hidden files"
                  : filter === "star"
                    ? "No starred files"
                    : "All files are hidden"}
          </p>
          <p className="text-black/60 text-sm font-medium">
            {debouncedSearch
              ? "Try a different search term or filter."
              : !hasAnyFiles
                ? "Share the upload link to receive encrypted files."
                : filter === "hidden"
                  ? "Files you hide will show up here."
                  : filter === "star"
                    ? "Star files from their menu to quick-access them here."
                    : "Switch to the Hidden tab to view hidden files."}
          </p>
        </NBCard>
      )}
    </div>
  );
}

export default LinkPage;
